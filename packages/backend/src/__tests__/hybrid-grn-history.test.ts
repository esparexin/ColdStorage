import { hybridSubscriptions } from '@cold-storage/contracts';
import { confirmHybridRate } from '../modules/grn/handlers/confirm-hybrid-rate.handler.js';
import { commodityService } from '../modules/commodities/commodity.service.js';
import { runInTransaction } from '../modules/common/mongo-retry.helper.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { resetAllFinancialCollections, seedCommodityWithRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Hybrid GRN persistence', () => {
  useHistoricalTestingDates();
  const app = createApp();
  const facilityId = 'fac-calendar';
  const commodityId = 'cmd-calendar';
  let adminToken: string;
  let customerId: string;
  const post = (path: string) => request(app).post(`/api/facilities/${facilityId}/${path}`)
    .set('Authorization', `Bearer ${adminToken}`);

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await createAuthSeeder(config.jwtSecret)({
      userId: 'calendar-admin', username: 'calendar.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });
  afterAll(disconnectTestDatabase);
  afterEach(() => { vi.useRealTimers(); });
  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'CAL', name: 'Calendar Storage' });
    customerId = await seedCustomer({ facilityId, name: 'Seller' });
  });
  async function createLot() {
    const date = new Date('2026-10-10T07:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], now: date });
    await seedCommodityWithRates({
      id: commodityId, name: 'Potato', seasonDuration: 'Seasonal_3M', hamaliApplicable: true, hamaliRate: 5,
      monthly: { small: 21, big: 31 }, seasonal: { small: 75, big: 80 },
    });
    const data = {
      commodityId, customerId, chamber: 'CH-01', bagType: 'Hybrid', rentType: 'Monthly',
      bags: 12, date, grnNumber: '0410', smallBags: 12, bigBags: 0,
    };
    expect((await post('grns').send(data)).status).toBe(400);
    expect((await post('grns').send({ ...data, bagPrice: 5 })).status).toBe(400);
    const created = await post('grns').send({ ...data, bagPrice: 100 });
    expect(created.status, created.body.error).toBe(201);
    const grnId = created.body.grn.id;
    const doc = await GrnModel.findOne({ id: grnId }).orFail();
    expect(doc.hybridRenewals).toBeUndefined();
    expect(doc.completedRentThrough).toBeUndefined();
    for (const [day, hamaliRate] of [['2026-10-20', 8], ['2026-11-20', 9], ['2026-12-12', 5]] as const) {
      const effectiveFrom = new Date(day);
      vi.setSystemTime(effectiveFrom);
      await commodityService.updateCommodity(commodityId, { hamaliRate, effectiveFrom });
    }
    vi.setSystemTime(new Date('2026-12-14T07:00:00Z'));
    return grnId as string;
  }

  const confirm = (id: string, start: string, rate: number) =>
    confirmHybridRate(facilityId, id, { start, rate }, 'calendar-admin');

  it('preserves dated snapshots and rolls back the exclusive cutoff with the transaction', async () => {
    const grnId = await createLot();
    await expect(confirm(grnId, '2026-12-10', 140)).rejects.toThrow('not due');
    await expect(confirm(grnId, '2026-11-10', 8)).rejects.toThrow('exceed');
    await Promise.all([confirm(grnId, '2026-11-10', 120), confirm(grnId, '2026-11-10', 120)]);
    await expect(confirm(grnId, '2026-11-10', 125)).rejects.toThrow('different rate');
    await confirm(grnId, '2026-12-10', 140);
    const persisted = await GrnModel.findOne({ id: grnId }).lean().orFail();
    expect(persisted).toMatchObject({ bagPrice: 100, hamaliRate: 5, hybridRenewals: [
      { start: '2026-11-10', rate: 120, hamaliRate: 8 },
      { start: '2026-12-10', rate: 140, hamaliRate: 9 },
    ] });
    const res = await request(app).get('/api/grns/' + grnId).set('Authorization', 'Bearer ' + adminToken);
    expect(res.status, res.body.error).toBe(200);
    expect(res.body.grn.hybridRenewals).toEqual(JSON.parse(JSON.stringify(persisted.hybridRenewals)));
    const plan = hybridSubscriptions(persisted, new Date());
    expect(plan.activeNet).toBe(131);
    const { amount, completedRentThrough } = plan.settle(12);
    expect(amount).toBe(2484);
    expect(completedRentThrough).toEqual(new Date('2026-12-09T18:30:00Z'));
    await expect(runInTransaction(async session => {
      const doc = await GrnModel.findOne({ id: grnId }).session(session).orFail();
      doc.completedRentThrough = completedRentThrough;
      await doc.save({ session });
      expect(hybridSubscriptions(doc.toObject(), new Date()).settle(12).amount).toBe(0);
      throw new Error('Rollback');
    })).rejects.toThrow('Rollback');
    expect(await GrnModel.findOne({ id: grnId }).lean()).toEqual(persisted);
  });

  it('preserves the three confirmed net rates on partial physical release', async () => {
    const grnId = await createLot();
    await confirm(grnId, '2026-11-10', 120);
    await confirm(grnId, '2026-12-10', 140);
    const out = await post('deliveries').send({
      grnId, date: new Date(), quantity: 2, bagCategory: 'Hybrid', monthlyBagPrice: 140,
      vehicleNumber: 'AP 26 TA 1234', gpNumber: 'GP-A', driverName: 'Ramu',
    });
    expect(out.status, out.body.error).toBe(201);
    expect(out.body.delivery.rentCharge).toBe(686);
    expect(out.body.delivery).toMatchObject({ billedNetRentAmount: 676, billedHamaliAmount: 10 });
    const first = await DeliveryChallanModel.findOne({ grnId, id: out.body.delivery.id }).lean().orFail();
    expect(first).toMatchObject({ rentCharge: 686, billedNetRentAmount: 676, billedHamaliAmount: 10 });
    await commodityService.updateCommodity(commodityId, { hamaliRate: 12, effectiveFrom: new Date() });
    const second = await post('deliveries').send({
      grnId, date: new Date(), quantity: 2, bagCategory: 'Hybrid', monthlyBagPrice: 140,
      vehicleNumber: 'AP 26 TA 1234', gpNumber: 'GP-B', driverName: 'Ramu',
    });
    expect(second.status, second.body.error).toBe(201);
    expect(second.body.delivery).toMatchObject({ rentCharge: 700, billedNetRentAmount: 676, billedHamaliAmount: 24 });
    expect(await DeliveryChallanModel.findOne({ grnId, id: first.id }).lean()).toEqual(first);
    expect(await GrnModel.findOne({ id: grnId }).lean()).toMatchObject({ hamaliRate: 5, bagPrice: 100 });
  });
});
