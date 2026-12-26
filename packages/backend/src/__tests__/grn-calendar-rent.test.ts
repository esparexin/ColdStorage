import { grnService } from '../modules/grn/grn.service.js';
import { groupService } from '../modules/groups/group.service.js';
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
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('10-month calendar GRNs', () => {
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
  async function seedRates() {
    await seedCommodityWithRates({
      id: commodityId, name: 'Mirchi', hamaliApplicable: true, hamaliRate: 4,
      seasonal: { small: 50, big: 80 }, monthly: { small: 10, big: 15 },
    });
  }

  it('rejects a stale quoted Monthly agreement instead of moving its prices to Seasonal', async () => {
    await seedRates();
    await post('grns').send({
      grnNumber: '0313', date: new Date(), commodityId, customerId, chamber: 'CH-01',
      rentType: 'Monthly', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentAmount: 100,
    }).expect(400);
    expect(await DeliveryChallanModel.countDocuments({ facilityId })).toBe(0);
    expect(await RentPaymentModel.countDocuments({ facilityId })).toBe(0);
  });

  it.each([
    ['2026-01-31', '2026-02-01', 120],
    ['2026-02-28', '2026-03-01', 520],
    ['2026-01-31', '2026-03-01', 580],
    ['2026-03-01', '2026-12-01', 460],
  ] as const)('prices %s to %s by calendar period', async (inward, outward, net) => {
    await seedRates();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(outward + 'T08:00:00Z') });
    const created = await post('grns').send({
      grnNumber: '0312', date: inward, commodityId, customerId, chamber: 'CH-01',
      rentType: 'Seasonal', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
    }).expect(201);
    const out = await post('deliveries').send({
      grnId: created.body.grn.id, date: outward, smallBags: 10, bigBags: 0,
      gpNumber: 'GP-0312', vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu',
    }).expect(201);
    expect(out.body.delivery).toMatchObject({ rentCharge: net + 40, billedNetRentAmount: net, billedHamaliAmount: 40 });
  });

  it('uses calendar months for a Jan 31 inward through sorting, transfer, merge and March dispatch', async () => {
    const feb = new Date('2026-02-01T08:00:00Z');
    const march = new Date('2026-03-01T08:00:00Z');
    await seedRates();
    vi.useFakeTimers({ toFake: ['Date'], now: feb });
    const lot = { commodityId, chamber: 'CH-01', bagType: 'S/B', rentType: 'Monthly', bigBags: 0 };
    const inward = await post('grns').send({ ...lot, grnNumber: '0310', date: '2026-01-31', customerId,
      bags: 10, smallBags: 10 }).expect(201);
    const grnId = inward.body.grn.id;
    expect(inward.body.grn.rentType).toBe('Seasonal');
    async function groupFor(id: string) {
      const group = await groupService.createGroup(facilityId, { name: 'Lot ' + id }, 'calendar-admin');
      await groupService.assignGrns(facilityId, group.id, { grnIds: [id] }, 'calendar-admin');
      return async () => (await groupService.getGroupById(facilityId, group.id))?.stockSummary.totalBags;
    }
    const sourceStock = await groupFor(grnId);
    expect(await sourceStock()).toBe(10);
    const sorted = await post('internal-movements/repack').send({ grnId,
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0 },
      resultingBagType: 'S/B', repackedSmallBags: 8, repackedBigBags: 0, remarks: 'February repack' }).expect(200);
    expect(sorted.body.grn.activeNetRent).toBeNull();
    expect((await grnService.getGrnById(grnId))?.activeNetRent).toBe(48);
    const jan = await DeliveryChallanModel.findOne({ grnId }).lean();
    expect(jan).toMatchObject({ rentCharge: 60, billedHamaliAmount: 0 });
    await post('rent/collect').send({ grnId, deliveryId: jan!.id, amountPaid: 60, paymentMode: 'Cash', paymentDate: feb }).expect(201);
    const paid = await RentPaymentModel.findOne({ grnId }).lean();
    expect(paid?.amountPaid).toBe(60);
    const newCustomerId = await seedCustomer({ facilityId, name: 'Buyer' });
    const transfer = await post('internal-movements/transfer-ownership').send({ grnId, newCustomerId,
      confirmedSmallBags: 8, confirmedBigBags: 0, movementDate: feb, paymentDecision: 'AGREED_PENDING', remarks: 'February transfer' }).expect(200);
    expect(transfer.body.grn.activeNetRent).toBe(48);
    expect(await sourceStock()).toBe(8);
    expect(await DeliveryChallanModel.countDocuments({ facilityId })).toBe(1);
    vi.setSystemTime(march);
    const target = await post('grns').send({ ...lot, grnNumber: '0311', date: march, customerId: newCustomerId,
      bags: 2, smallBags: 2 }).expect(201);
    const targetGrnId = target.body.grn.id;
    const targetStock = await groupFor(targetGrnId);
    expect(await targetStock()).toBe(2);
    const merge = await post('internal-movements/merge').send({ targetGrnId, sourceGrnIds: [grnId],
      movementDate: march, destinationChamber: 'CH-01', remarks: 'March merge' }).expect(200);
    expect(merge.body.targetGrn).toMatchObject({ activeNetRent: 460, bags: 10 });
    expect(await sourceStock()).toBe(0);
    expect(await targetStock()).toBe(10);
    expect(await DeliveryChallanModel.countDocuments({ facilityId })).toBe(2);
    expect(await DeliveryChallanModel.findOne({ grnId, id: { $ne: jan!.id } }).lean()).toMatchObject({ rentCharge: 48, billedHamaliAmount: 0 });
    const out = await post('deliveries').send({ grnId: targetGrnId, date: march, smallBags: 10, bigBags: 0,
      gpNumber: 'GP-0311', vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu' }).expect(201);
    expect(out.body.delivery).toMatchObject({ rentCharge: 500, billedNetRentAmount: 460, billedHamaliAmount: 40 });
    expect(await targetStock()).toBe(0);
    expect(await DeliveryChallanModel.findOne({ id: jan!.id }).lean()).toEqual(jan);
    expect(await RentPaymentModel.findOne({ id: paid!.id }).lean()).toEqual(paid);
  });
  for (const m of [1, 2, 3]) for (const act of ['sort', 'transfer', 'merge', 'chain', 'direct']) for (const varying of [true, false]) {
    it(`month ${m}, ${act}, ${varying ? 'changing' : 'fixed'} Hamali after paid partial withdrawal`, async () => {
      await seedCommodityWithRates({ id: commodityId, name: 'Mirchi', hamaliApplicable: true, hamaliRate: 4 });
      const dt = (n: number, d = 10) => new Date('2026-0' + n + '-' + String(d).padStart(2, '0') + 'T08:00:00Z');
      vi.useFakeTimers({ toFake: ['Date'], now: dt(1) });
      const setRates = async (n: number, h: number, ms: number, mb: number, ss: number, sb: number) => {
        const effectiveFrom = dt(n, 1);
        if (varying && n > 1) await commodityService.updateCommodity(commodityId, { hamaliRate: h, effectiveFrom });
        await commodityRateService.upsertRateBatch(commodityId, [
          { commodityId, rentType: 'Monthly', smallRate: ms, bigRate: mb, effectiveFrom },
          { commodityId, rentType: 'Seasonal', smallRate: ss, bigRate: sb, effectiveFrom }]);
      };
      const rates = async (n: number) => {
        vi.setSystemTime(dt(n));
        if (n === 1) await setRates(1, 4, 10, 15, 50, 80);
        if (n === 2) await setRates(2, 5, 13, 18, 52, 82);
        if (n === 3) await setRates(3, 6, 16, 21, 56, 86);
        if (n === 4) await setRates(4, 8, 20, 25, 68, 98);
      };
      const req = async (path: string, data: object) => {
        const r = await post(path).send(data);
        expect(r.status, path + JSON.stringify(r.body.error ?? r.body.details)).toBe(path.startsWith('internal') ? 200 : 201);
        return r.body;
      };
      const lot = { commodityId, chamber: 'CH-01', bagType: 'S/B', rentType: 'Seasonal' };
      for (let n = 1; n <= m; n++)await rates(n);
      const grnId = (await req('grns', { ...lot, customerId, grnNumber: '0101', date: dt(m), bags: 100, smallBags: 60, bigBags: 40 })).grn.id;
      let id = grnId;
      const out = async (smallBags: number, bigBags: number, date: Date, gpNumber: string) => {
        vi.setSystemTime(date);
        const { delivery: d } = await req('deliveries', { grnId: id, date, smallBags, bigBags, gpNumber, vehicleNumber: 'AP 26 TA 1234', driverName: 'Ramu' });
        return [d.billedNetRentAmount, d.billedHamaliAmount, d.rentCharge];
      };
      const { readLedgerBalance } = await import('../modules/inventory/ledger-balance.js');
      const first = await out(10, 10, dt(m, 15), 'GP-A');
      expect(await readLedgerBalance(facilityId, id)).toMatchObject({ smallBags: 50, bigBags: 30, total: 80 });
      expect(first[2]).toBe([0, 250, 310, 1420][m]);
      const original = await DeliveryChallanModel.findOne({ grnId }).lean();
      expect(original).toBeTruthy();
      await req('rent/collect', { grnId, deliveryId: original!.id, amountPaid: first[2], paymentMode: 'Cash', paymentDate: dt(m, 15) });
      const paid = await RentPaymentModel.findOne({ grnId }).lean();
      expect(paid?.amountPaid).toBe(first[2]);
      const completed = m === 1 ? (varying ? 1420 : 1500) : m === 2 ? (varying ? 790 : 870) : 0;
      const march = varying ? 4900 : 5060;
      const repacked = varying ? 4650 : 4800;
      let big = 30;
      const target = (sCount: number) => (varying ? 60 : 64) * sCount + (varying ? 90 : 94) * big;
      let s = 50;
      const read = async (step: string) => {
        const doc = await GrnModel.findOne({ id }).lean();
        const bills = await DeliveryChallanModel.find({ facilityId, billScope: 'PRIOR_STOCK' }).lean();
        expect(bills.map(b => [b.rentCharge, b.billedHamaliAmount])).toEqual(completed ? [[completed, 0]] : []);
        expect(await readLedgerBalance(facilityId, id)).toMatchObject({ smallBags: s, bigBags: big, total: s + big });
        if (step === 'S') expect(doc?.activeNetRent).toBeNull();
        expect((await grnService.getGrnById(id))?.activeNetRent).toBe(step === 'M' ? target(s) : s === 45 ? repacked : march);
      };

      for (let n = m + 1; n <= 4; n++)await rates(n);
      const date = dt(4, 15); vi.setSystemTime(date);
      const chain = act === 'chain';
      const buyer = await seedCustomer({ facilityId, name: 'Buyer' });

      if (chain || act === 'sort') {
        await req('internal-movements/repack', { grnId, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 80, confirmedSmallBags: 50, confirmedBigBags: 30 }, resultingBagType: 'S/B', repackedSmallBags: 45, repackedBigBags: 30, remarks: 'Physical repack' });
        s = 45; await read('S');
      }
      if (chain || act === 'transfer') {
        await req('internal-movements/transfer-ownership', { grnId, newCustomerId: buyer, confirmedSmallBags: s, confirmedBigBags: 30, movementDate: date, paymentDecision: 'AGREED_PENDING', remarks: 'Transfer remaining stock' });
        await read('T');
      }
      if (chain || act === 'merge') {
        id = (await req('grns', { ...lot, customerId: chain ? buyer : customerId, grnNumber: '0102', date: dt(4, 12), bags: 50, smallBags: 30, bigBags: 20 })).grn.id;
        vi.setSystemTime(dt(5)); await setRates(5, 10, 24, 30, 85, 110);
        const mergeDate = dt(5, 15); vi.setSystemTime(mergeDate);
        await req('internal-movements/merge', { targetGrnId: id, sourceGrnIds: [grnId], movementDate: mergeDate, destinationChamber: 'CH-01', remarks: 'Merge remainder', sourceConfirmations: { [grnId]: { category: 'S/B', smallBags: s, bigBags: 30 } } });
        s += 30; big += 20; await read('M');
        const partial = await out(25, 15, dt(5, 17), 'GP-M');
        expect(partial).toEqual(varying ? [2850, 400, 3250] : [3010, 160, 3170]);
        s -= 25; big -= 15; await read('M');
      }
      const last = await out(s, big, dt(chain || act === 'merge' ? 5 : 4, 20), 'GP-B');
      const net = act === 'direct' ? completed + march : act === 'sort' ? repacked : act === 'transfer' ? march : target(s);
      expect(last[0]).toBe(net);
      expect(last[2]).toBe(net + last[1]);
      expect(await DeliveryChallanModel.findOne({ id: original!.id }).lean()).toEqual(original);
      expect(await RentPaymentModel.find({ facilityId }).lean()).toEqual([paid]);
      expect((await readLedgerBalance(facilityId, id)).total).toBe(0);
      expect(last[1]).toBe((s + big) * (varying ? (act === 'merge' || chain ? 10 : 8) : 4));
      expect((await GrnModel.findOne({ id }).lean())?.status).toBe('OPEN');
    });
  }
});
