import { commodityService } from '../modules/commodities/commodity.service.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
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
  it.each(['Monthly', 'Seasonal_3M', 'Seasonal'])('%s keeps independent Outward snapshots across elapsed periods', async rentType => {
    const date = new Date('2026-01-10T07:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], now: date });
    await seedCommodityWithRates({
      id: commodityId, name: 'Potato', seasonDuration: rentType === 'Seasonal' ? 'Seasonal' : 'Seasonal_3M',
      hamaliApplicable: true, hamaliRate: 5, monthly: { small: 21, big: 31 }, seasonal: { small: 75, big: 80 },
    });
    const created = await post('grns').send({ commodityId, customerId, chamber: 'CH-01', rentType, bags: 100, date, grnNumber: '4104' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const grnId = created.body.grn.id;
    const original = await GrnModel.findOne({ id: grnId }).lean().orFail();
    expect(original.bagPrice).toBeNull();
    expect(original.isCompositionVerified).toBe(false);
    const firstBills = [];
    let firstPayment;
    for (const [day, price, amount, balance, rate] of [
      ['2026-01-15', 30, 600, 80, 5], ['2026-05-15', 35, 700, 60, 8], ['2026-12-15', 28, 560, 40, 8],
    ] as const) {
      vi.setSystemTime(new Date(day + 'T07:00:00Z'));
      ({ token: adminToken } = await createAuthSeeder(config.jwtSecret)({
        userId: 'calendar-admin', username: 'calendar.admin', role: 'ADMIN', facilityIds: [facilityId],
      }));
      if (balance === 60) await commodityService.updateCommodity(commodityId, { hamaliRate: rate, effectiveFrom: new Date() });
      const input = { grnId, date: new Date(), quantity: 20, bagCategory: 'Hybrid',
        vehicleNumber: 'AP 26 TA 1234', gpNumber: 'GP-' + balance, driverName: 'Ramu' };
      expect((await post('deliveries').send(input)).status).toBe(400);
      const out = await post('deliveries').send({ ...input, bagPrice: price,
        ...(balance === 80 ? { paymentAmount: 100, paymentMode: 'Cash' } : {}) });
      expect(out.status, JSON.stringify(out.body)).toBe(201);
      expect(out.body.summary.remainingDeliveryBalance).toBe(balance);
      const bill = await DeliveryChallanModel.findOne({ id: out.body.delivery.id }).lean().orFail();
      expect(bill).toMatchObject({ bagPrice: price, rentCharge: amount, billedHamaliAmount: rate * 20, billedNetRentAmount: amount - rate * 20 });
      firstBills.push(bill);
      const payments = await RentPaymentModel.find({ grnId }).lean();
      if (balance === 80) {
        expect(payments).toHaveLength(1);
        firstPayment = payments[0];
        expect(firstPayment.amountPaid).toBe(100);
      }
      expect(payments).toEqual([firstPayment]);
      const stock = await GrnModel.findOne({ id: grnId }).lean().orFail();
      expect(stock).toMatchObject({ bagType: original.bagType, bagPrice: null, isCompositionVerified: false });
      expect(stock.completedRentThrough).toBeUndefined();
    }
    expect(await DeliveryChallanModel.find({ grnId }).sort({ date: 1 }).lean()).toEqual(firstBills);
  });
});
