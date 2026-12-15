import { hybridSubscriptions } from '@cold-storage/contracts';
import { grnService } from '../modules/grn/grn.service.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { useHistoricalTestingDates } from './helpers/historical-dates-env.js';
import { resetAllFinancialCollections, seedCommodityWithRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Hybrid completed rent on internal movements', () => {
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

  const today = new Date('2026-12-14T07:00:00Z');
  async function inward(rentType: string, start: string, numbers = ['0410']) {
    const date = new Date(start + 'T07:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], now: date });
    await seedCommodityWithRates({
      id: commodityId, name: 'Potato', seasonDuration: rentType === 'Seasonal' ? 'Seasonal' : 'Seasonal_3M',
      hamaliApplicable: true, hamaliRate: 5, monthly: { small: 21, big: 31 }, seasonal: { small: 75, big: 80 },
    });
    const ids: string[] = [];
    for (const grnNumber of numbers) {
      const { body, status } = await post('grns').send({
        commodityId, customerId, chamber: 'CH-01', bagType: 'Hybrid', rentType, bags: 12,
        date, grnNumber, bagPrice: 25, smallBags: 12, bigBags: 0,
      });
      expect(status, body.error).toBe(201);
      ids.push(body.grn.id);
    }
    vi.setSystemTime(today);
    return ids;
  }

  async function confirm(id: string, start: string, rate: number) {
    const { body, status } = await post(`grns/${id}/hybrid-renewals`).send({ start, rate });
    expect(status, body.error).toBe(200);
  }

  async function snapshot() {
    return {
      stock: await GrnModel.find({ facilityId }).sort({ id: 1 }).lean(),
      ledger: await InventoryTransactionModel.countDocuments({ facilityId }),
      movements: await InternalMovementModel.countDocuments({ facilityId }),
      bills: await DeliveryChallanModel.find({ facilityId }).lean(),
      payments: await RentPaymentModel.find({ facilityId }).lean(),
    };
  }

  const profiles = [
    ['Monthly', '2026-10-10', '2026-11-10', '2026-12-10'],
    ['Seasonal_3M', '2026-08-10', '2026-11-10', '2026-12-10'],
    ['Seasonal', '2026-01-10', '2026-02-01', '2026-03-01'],
  ] as const;

  it.each(profiles)('%s settles completed rent on transfer before any repack', async (type, start, past, current) => {
    const [grnId] = await inward(type, start);
    const newCustomerId = await seedCustomer({ id: 'buyer', facilityId, name: 'Buyer' });
    await confirm(grnId, past, 35);
    await confirm(grnId, current, 105);
    const result = await post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId, movementDate: today, sourceBagCategory: 'Hybrid', sourceQuantity: 12,
      paymentDecision: 'AGREED_PENDING', remarks: 'Transfer',
    });
    expect(result.status, result.body.error).toBe(200);
    expect(await DeliveryChallanModel.find({ grnId }).lean()).toMatchObject([
      { rentCharge: 600, billedHamaliAmount: 0, customerId: newCustomerId },
    ]);
    const plan = hybridSubscriptions(result.body.grn, today);
    expect(plan.activeNet).toBe(100);
    expect(plan.settle(12).amount).toBe(0);
  });

  it.each(profiles)('%s blocks missing history, bills once and preserves the active agreement', async (type, start, past, current) => {
    const [grnId] = await inward(type, start);
    const newCustomerId = await seedCustomer({ id: 'buyer', facilityId, name: 'Buyer' });
    const repack = (bags: number) => post('internal-movements/repack').send({
      grnId, confirmation: { grnId, confirmedBagType: 'Hybrid', confirmedBags: bags, monthlyBagPrice: 999, seasonalBagPrice: 999 },
      resultingBagType: 'Hybrid', remarks: 'Physical repack', repackedQuantity: bags - 1, repackBagPrice: bags === 12 ? 999 : undefined,
    });
    const transfer = (sourceQuantity: number) => post('internal-movements/transfer-ownership').send({
      grnId, newCustomerId, movementDate: today, sourceBagCategory: 'Hybrid', sourceQuantity,
      sourceMonthlyBagPrice: type === 'Monthly' ? 999 : undefined, paymentDecision: 'AGREED_PENDING', remarks: 'Transfer',
    });
    const before = await snapshot();
    for (const activity of [repack, transfer]) {
      const rejected = await activity(12);
      expect(rejected.status).toBe(400);
      expect(rejected.body.error).toContain(past);
      expect(await snapshot()).toEqual(before);
    }
    await confirm(grnId, past, 35);
    expect((await repack(12)).body.error).toContain(current);
    await confirm(grnId, current, 105);
    const original = await GrnModel.findOne({ id: grnId }).lean();
    for (const bags of [12, 11]) {
      const result = await repack(bags);
      expect(result.status, result.body.error).toBe(200);
      const lot = await grnService.getGrnById(grnId);
      expect(lot!.closingBags).toBe(bags - 1);
      expect(hybridSubscriptions(lot!, today).activeNet).toBe(100);
    }
    const result = await transfer(10);
    expect(result.status, result.body.error).toBe(200);
    expect(hybridSubscriptions(result.body.grn, today).activeNet).toBe(100);
    expect(await GrnModel.findOne({ id: grnId }).lean()).toMatchObject({
      date: original!.date, hybridRenewals: original!.hybridRenewals,
    });
    expect(await DeliveryChallanModel.find({ grnId }).lean()).toMatchObject([
      { rentCharge: 600, billedHamaliAmount: 0, billScope: 'PRIOR_STOCK' },
    ]);
    const outward = await post('deliveries').send({
      grnId, date: today, quantity: 2, bagCategory: 'Hybrid', monthlyBagPrice: 999, seasonalBagPrice: 999,
      vehicleNumber: 'AP 26 TA 1234', gpNumber: 'GP-A', driverName: 'Ramu',
    });
    expect(outward.status, outward.body.error).toBe(201);
    expect(outward.body.delivery).toMatchObject({ rentCharge: 210, billedNetRentAmount: 200, billedHamaliAmount: 10 });
  });

  it.each(profiles)('%s validates both sides before merge, rolls back late failure and bills each GRN once on retry', async (type, start, past, current) => {
    const [targetGrnId, source] = await inward(type, start, ['0410', '0411']);
    const merge = () => post('internal-movements/merge').send({
      targetGrnId, sourceGrnIds: [source], movementDate: today, destinationChamber: 'CH-01',
      remarks: 'Hybrid merge', targetBagPrice: type === 'Monthly' ? 888 : undefined, targetBagType: 'Hybrid', targetQuantity: 12,
      sourceBagCategory: 'Hybrid', sourceQuantity: 12, sourceMonthlyBagPrice: type === 'Monthly' ? 888 : undefined,
      idempotencyKey: 'hybrid-merge-unique-key',
    });
    for (const id of [targetGrnId, source]) {
      const before = await snapshot();
      const rejected = await merge();
      expect(rejected.status).toBe(400);
      expect(rejected.body.error).toContain(past);
      expect(await snapshot()).toEqual(before);
      await confirm(id, past, id === source ? 35 : 45);
      await confirm(id, current, id === source ? 105 : 125);
    }
    const before = await snapshot();
    const fail = vi.spyOn(InternalMovementModel, 'create').mockRejectedValueOnce(new Error('Late merge failure'));
    try {
      const failed = await merge();
      expect(fail).toHaveBeenCalledOnce();
      expect(failed.status).toBeGreaterThanOrEqual(400);
    } finally {
      fail.mockRestore();
    }
    expect(await snapshot()).toEqual(before);
    for (let i = 0; i < 2; i++) {
      const result = await merge();
      expect(result.status, result.body.error).toBe(200);
      expect(result.body.targetGrn).toMatchObject({ bags: 24 });
      expect(hybridSubscriptions(result.body.targetGrn, today).activeNet).toBe(120);
    }
    const bills = await DeliveryChallanModel.find({ facilityId }).lean();
    expect(bills).toHaveLength(2);
    expect(bills).toContainEqual(expect.objectContaining({ grnId: source, rentCharge: 600, billedHamaliAmount: 0 }));
    expect(bills).toContainEqual(expect.objectContaining({ grnId: targetGrnId, rentCharge: 720, billedHamaliAmount: 0 }));
  });
});
