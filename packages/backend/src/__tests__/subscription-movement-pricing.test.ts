import { grnService } from '../modules/grn/grn.service.js';
import { commodityService } from '../modules/commodities/commodity.service.js';
import { commodityRateService } from '../modules/commodities/commodity-rate.service.js';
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
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Monthly and three-month historical pricing', () => {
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
  it('uses agreed Hybrid prices for February and March on the same GRN', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-02-28T08:00:00Z') });
    await seedCommodityWithRates({ id: commodityId, name: 'Mirchi', hamaliApplicable: true, hamaliRate: 4,
      seasonal: { small: 50, big: 80 }, monthly: { small: 10, big: 15 } });
    const created = await post('grns').send({
      grnNumber: '0314', date: '2026-02-28', commodityId, customerId, chamber: 'CH-01',
      rentType: 'Seasonal', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
    }).expect(201);
    await post('internal-movements/repack').send({
      grnId: created.body.grn.id, movementDate: '2026-02-28',
      confirmation: { grnId: created.body.grn.id, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0 },
      resultingBagType: 'Hybrid', repackedQuantity: 10, repackBagPrice: 14, remarks: 'Confirm Hybrid via repack',
    }).expect(200);
    vi.setSystemTime(new Date('2026-03-01T08:00:00Z'));
    const path = `grns/${created.body.grn.id}/hybrid-renewals`;
    const start = '2026-03-01';
    await post(path).send({ start, rate: 4 }).expect(400);
    await post(path).send({ start, rate: 64, hamaliRate: 0 }).expect(400);
    const confirmed = await post(path).send({ start, rate: 64 }).expect(200);
    expect(confirmed.body.grn.activeNetRent).toBe(600);
    await post(path).send({ start, rate: 80 }).expect(400);
    expect(await DeliveryChallanModel.countDocuments({ grnId: created.body.grn.id })).toBe(0);
    const out = await post('deliveries').send({
      grnId: created.body.grn.id, date: '2026-03-01', bagCategory: 'Hybrid', quantity: 10,
      seasonalBagPrice: 64, monthlyBagPrice: 14, gpNumber: 'GP-0314', vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu',
    }).expect(201);
    expect(out.body.delivery).toMatchObject({ rentCharge: 740, billedNetRentAmount: 700, billedHamaliAmount: 40 });
  });

  it.each(['S/B', 'Hybrid'])('keeps ₹95 storage for %s and prices only dispatched bags at the latest Hamali', async bagType => {
    const start = new Date('2026-04-10'), change = new Date('2026-06-01'), date = new Date('2026-08-20');
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    await seedCommodityWithRates({ id: commodityId, name: 'Chilli', hamaliApplicable: true, hamaliRate: 5,
      seasonal: { small: 100, big: 120 }, monthly: { small: 15, big: 20 } });
    const hybrid = bagType === 'Hybrid';
    const created = await post('grns').send({ commodityId, customerId, chamber: 'CH-01', bagType: 'S/B', rentType: 'Seasonal',
      date: start, grnNumber: '0810', bags: 100, smallBags: 100, bigBags: 0 }).expect(201);
    const grnId = created.body.grn.id;
    if (hybrid) {
      await post('internal-movements/repack').send({
        grnId, movementDate: start,
        confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 100, confirmedBigBags: 0 },
        resultingBagType: 'Hybrid', repackedQuantity: 100, repackBagPrice: 100, remarks: 'Confirm Hybrid via repack',
      }).expect(200);
    }
    vi.setSystemTime(change);
    await commodityService.updateCommodity(commodityId, { hamaliRate: 8, effectiveFrom: change });
    await commodityRateService.upsertRate({ commodityId, rentType: 'Seasonal', smallRate: 120, bigRate: 140, effectiveFrom: change });
    vi.setSystemTime(date);
    const repack = await post('internal-movements/repack').send({
      grnId, confirmation: { grnId, confirmedBagType: bagType, confirmedBags: 100,
        ...(hybrid ? { seasonalBagPrice: 100 } : { confirmedSmallBags: 100, confirmedBigBags: 0 }) },
      resultingBagType: bagType, remarks: 'Physical repack',
      ...(hybrid ? { repackedQuantity: 90, repackSeasonalBagPrice: 100 } : { repackedSmallBags: 90, repackedBigBags: 0 }),
    });
    expect(repack.status, JSON.stringify(repack.body.error ?? repack.body.details)).toBe(200);
    expect(repack.body.grn).toMatchObject({ bags: 90, activeNetRent: null });
    expect(await DeliveryChallanModel.countDocuments({ grnId })).toBe(0);
    const delivery = await post('deliveries').send({ grnId, date, gpNumber: 'GP-30', vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu',
      rentCharge: 3090, ...(hybrid ? { quantity: 30, bagCategory: 'Hybrid', seasonalBagPrice: 100 } : { smallBags: 30, bigBags: 0 }) });
    expect(delivery.status, JSON.stringify(delivery.body.error)).toBe(201);
    expect(delivery.body.delivery).toMatchObject({ billedNetRentAmount: 2850, billedHamaliAmount: 240, billedHamaliRate: 8, rentCharge: 3090 });
    expect((await grnService.getGrnById(grnId))?.closingBags).toBe(60);
  });

  it.each(['Monthly', 'Seasonal_3M'] as const)('confirms each %s Hybrid renewal once and preserves partial dispatches', async rentType => {
    const start = new Date('2026-04-10');
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    await seedCommodityWithRates({ id: commodityId, name: 'Beans', seasonDuration: 'Seasonal_3M',
      hamaliApplicable: true, hamaliRate: 5, seasonal: { small: 80, big: 90 }, monthly: { small: 18, big: 22 } });
    const lot = { commodityId, customerId, chamber: 'CH-01', date: start, grnNumber: '0899', bags: 10, rentType };
    await post('grns').send({ ...lot, bagType: 'Hybrid', bagPrice: 100 }).expect(400);
    const grnId = (await post('grns').send({ ...lot, bagType: 'S/B', smallBags: 10, bigBags: 0 }).expect(201)).body.grn.id;
    await post('internal-movements/repack').send({
      grnId, movementDate: start,
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0 },
      resultingBagType: 'Hybrid', repackedQuantity: 10, repackBagPrice: 100, remarks: 'Confirm Hybrid via repack',
    }).expect(200);
    const renewal = rentType === 'Monthly' ? '2026-05-10' : '2026-07-10';
    const change = new Date('2026-04-15');
    vi.setSystemTime(change);
    await commodityService.updateCommodity(commodityId, { hamaliRate: 8, effectiveFrom: change });
    const dispatch = (gpNumber: string) => post('deliveries').send({ grnId, date: new Date(), gpNumber, vehicleNumber: 'AP 26 TA 1234',
      driverName: 'Ramu', quantity: 2, bagCategory: 'Hybrid', seasonalBagPrice: 999, monthlyBagPrice: 999 });
    const before = await dispatch('GP-101').expect(201);
    expect(before.body.delivery.rentCharge).toBe(206);
    vi.setSystemTime(new Date(renewal));
    await dispatch('GP-102').expect(400);
    const confirmed = await post(`grns/${grnId}/hybrid-renewals`).send({ start: renewal, rate: 120 });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(confirmed.body.grn.activeNetRent).toBe(896);
    vi.setSystemTime(new Date(new Date(renewal).getTime() + 86400000));
    await commodityService.updateCommodity(commodityId, { hamaliRate: 10, effectiveFrom: new Date() });
    const after = await dispatch('GP-103').expect(201);
    expect(after.body.delivery).toMatchObject({ billedNetRentAmount: 414, billedHamaliAmount: 20, rentCharge: 434 });
    expect(await DeliveryChallanModel.countDocuments({ grnId })).toBe(2);
    expect(await DeliveryChallanModel.findOne({ id: before.body.delivery.id })).toMatchObject({ rentCharge: 206 });
  });

  for (const rentType of ['Monthly', 'Seasonal_3M', 'Seasonal'] as const) {
    it(`blocks all new ${rentType} charges before the first available price and rolls back stock`, async () => {
      const date = new Date('2026-06-15');
      vi.useFakeTimers({ toFake: ['Date'], now: date });
      await seedCommodityWithRates({ id: commodityId, name: 'Potato', seasonDuration: rentType === 'Seasonal' ? 'Seasonal' : 'Seasonal_3M' });
      await commodityRateService.upsertRateBatch(commodityId, [
        { commodityId, rentType: 'Monthly', smallRate: 20, bigRate: 30, effectiveFrom: new Date('2026-06-01') },
        { commodityId, rentType: 'Seasonal', smallRate: 60, bigRate: 70, effectiveFrom: new Date('2026-06-01') },
      ]);
      const lot = { facilityId, customerId, commodityId, rentType, bagType: 'S/B' as const, bags: 10, smallBags: 10, bigBags: 0 };
      const grnId = await seedGrn({ ...lot, date: new Date('2026-04-10') });
      const targetGrnId = await seedGrn({ ...lot, date });
      const newCustomerId = await seedCustomer({ facilityId, name: 'Buyer' });
      const before = await GrnModel.find({ facilityId }).lean();
      const common = { movementDate: date, remarks: 'No historic rate' };
      const counts = { confirmedSmallBags: 10, confirmedBigBags: 0 };
      for (const [path, input] of [
        ['deliveries', { grnId, date, smallBags: 5, bigBags: 0, gpNumber: 'GP-A', vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu' }],
        ['internal-movements/transfer-ownership', { grnId, ...common, ...counts, newCustomerId, paymentDecision: 'AGREED_PENDING' }],
        ['internal-movements/merge', { targetGrnId, ...common, sourceGrnIds: [grnId], destinationChamber: 'CH-01' }],
        ['internal-movements/repack', { grnId, ...common, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 10, ...counts },
          resultingBagType: 'S/B', repackedSmallBags: 8, repackedBigBags: 0 }],
      ] as const) {
        const res = await post(path).send(input);
        expect(res.status, path + JSON.stringify(res.body.error)).toBe(400);
        expect(res.body.error).toContain('Missing historical');
      }
      expect(await GrnModel.find({ facilityId }).lean()).toEqual(before);
      expect(await DeliveryChallanModel.countDocuments({ facilityId })).toBe(0);
      expect(await RentPaymentModel.countDocuments({ facilityId })).toBe(0);
    });
  }
  for (const rentType of ['Monthly', 'Seasonal_3M'] as const) {
    for (const action of ['repack', 'transfer-ownership', 'merge', 'direct']) {
      for (const renewal of [false, true]) {
        it(`${rentType} ${action} renewal=${renewal} keeps storage, labour and previous payments separate`, async () => {
          const start = new Date('2026-04-10T08:00:00Z');
          const changed = new Date('2026-04-15T08:00:00Z');
          const date = new Date(!renewal ? '2026-04-20' : rentType === 'Monthly' ? '2026-05-17' : '2026-07-17');
          vi.useFakeTimers({ toFake: ['Date'], now: start });
          await seedCommodityWithRates({ id: commodityId, name: 'Potato', seasonDuration: 'Seasonal_3M', hamaliApplicable: true, hamaliRate: 4 });
          async function prices(effectiveFrom: Date, monthly: number, seasonal: number) {
            await commodityRateService.upsertRateBatch(commodityId, [
              { commodityId, rentType: 'Monthly', smallRate: monthly, bigRate: monthly + 10, effectiveFrom },
              { commodityId, rentType: 'Seasonal', smallRate: seasonal, bigRate: seasonal + 10, effectiveFrom },
            ]);
          }
          const req = async (path: string, data: object) => {
            const res = await post(path).send(data);
            expect(res.status, path + JSON.stringify(res.body.error ?? res.body.details)).toBe(path.startsWith('internal') ? 200 : 201);
            return res.body;
          };
          await prices(start, 13, 56);
          const inward = async (grnNumber: string, bags: number, day: Date) => (await req('grns', {
            grnNumber, rentType, date: day, bags, smallBags: bags, bigBags: 0, commodityId, customerId, chamber: 'CH-01', bagType: 'S/B',
          })).grn;
          const lot = await inward('0410', 12, start);
          expect(lot.rentType).toBe(rentType);
          const grnId = lot.id;
          const dispatch = (id: string, smallBags: number, gpNumber: string, day: Date) => req('deliveries', {
            grnId: id, date: day, smallBags, bigBags: 0, gpNumber, vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu',
          });
          const base = rentType === 'Monthly' ? 9 : 52;
          const first = (await dispatch(grnId, 2, 'GP-A', start)).delivery;
          expect(first.rentCharge).toBe(2 * (base + 4));
          await req('rent/collect', { grnId, deliveryId: first.id, amountPaid: first.rentCharge, paymentMode: 'Cash', paymentDate: start });
          const bill = await DeliveryChallanModel.findOne({ id: first.id }).lean();
          const paid = await RentPaymentModel.findOne({ grnId }).lean();
          expect(paid?.amountPaid).toBe(first.rentCharge);
          vi.setSystemTime(changed);
          await commodityService.updateCommodity(commodityId, { hamaliRate: 6, effectiveFrom: changed });
          await prices(changed, 20, 68);
          vi.setSystemTime(date);
          let id = grnId;
          const common = { movementDate: date, remarks: 'Historical prices' };
          const counts = { confirmedSmallBags: 10, confirmedBigBags: 0 };
          const path = 'internal-movements/' + action;
          if (action === 'repack') {
            await req(path, { grnId, ...common, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 10, ...counts },
              resultingBagType: 'S/B', repackedSmallBags: 10, repackedBigBags: 0 });
          } else if (action === 'transfer-ownership') {
            const newCustomerId = await seedCustomer({ facilityId, name: 'Buyer' });
            await req(path, { grnId, ...common, ...counts, newCustomerId, paymentDecision: 'AGREED_PENDING' });
          } else if (action === 'merge') {
            id = (await inward('0411', 2, date)).id;
            await req(path, { ...common, targetGrnId: id, sourceGrnIds: [grnId], destinationChamber: 'CH-01' });
          }
          const bags = action === 'merge' ? 12 : 10;
          const labour = 6;
          const current = action === 'merge' ? (rentType === 'Monthly' ? 14 : 62) : renewal ? 14 : base;
          if (action === 'repack') expect((await GrnModel.findOne({ id }).lean())?.activeNetRent).toBeNull();
          if (action !== 'direct') expect((await grnService.getGrnById(id))?.activeNetRent).toBe(current * bags);
          if (action === 'transfer-ownership' && !renewal) {
            vi.setSystemTime(new Date(rentType === 'Monthly' ? '2026-05-17' : '2026-07-17'));
            expect((await grnService.getGrnById(id))?.activeNetRent).toBe(140);
            expect((await GrnModel.findOne({ id }).lean())?.activeNetRent).toBe(base * bags);
            vi.setSystemTime(date);
          }
          const prior = await DeliveryChallanModel.find({ facilityId, billScope: 'PRIOR_STOCK' }).lean();
          expect(prior.map(b => [b.rentCharge, b.billedHamaliAmount])).toEqual(renewal && action !== 'direct' ? [[10 * base, 0]] : []);
          const net = current + (renewal && action === 'direct' ? base : 0);
          const last = (await dispatch(id, bags, 'GP-B', date)).delivery;
          expect(last).toMatchObject({ rentCharge: bags * (net + labour), billedNetRentAmount: bags * net, billedHamaliAmount: bags * labour });
          expect(await DeliveryChallanModel.findOne({ id: first.id }).lean()).toEqual(bill);
          expect(await RentPaymentModel.findOne({ grnId }).lean()).toEqual(paid);
        });
      }
    }
  }
});
