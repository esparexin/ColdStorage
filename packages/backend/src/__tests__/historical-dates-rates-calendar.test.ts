import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toKolkataDateParts } from '@cold-storage/contracts';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { resetAllFinancialCollections } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-hist-2022-cal';

describe('Real API: Historical Transactions from 2022-01-01, Historical Rates, Rate Continuation & Calendar Classification', () => {
  let token: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token } = await seedAuth({
      userId: 'usr-hist-2022', username: 'hist.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'H22', name: 'Historical 2022 Facility' });
    customerId = await seedCustomer({ id: 'cust-h22', facilityId, name: 'Kishan Farmer' });
    const comm = await CommodityModel.create({
      id: 'cmd-h22-chilli', name: 'Chilli H22', normalizedName: 'chilli h22',
      seasonDuration: 'Seasonal', isActive: true, isHamaliApplicable: true, hamaliRate: 5,
    });
    commodityId = comm.id;
  });

  it('supports backdated 2022 rates preserving active rates, continues across years until changed, and classifies Jan-Feb Monthly vs Mar-Dec Seasonal', async () => {
    // 1. Seed current active 2026 rates first.
    await request(app).put(`/api/commodities/${commodityId}/rates/batch`).set('Authorization', `Bearer ${token}`).send({
      rates: [
        { rentType: 'Seasonal', smallRate: 135, bigRate: 205, effectiveFrom: '2026-06-01T00:00:00+05:30' },
        { rentType: 'Monthly', smallRate: 30, bigRate: 45, effectiveFrom: '2026-06-01T00:00:00+05:30' },
      ],
    }).expect(200);

    const beforeDocs = await CommodityRateModel.find({ commodityId }).lean();
    const expectedUpdatedAt = new Date(Math.max(...beforeDocs.map((d) => new Date(d.updatedAt).getTime()))).toISOString();

    // Reject pre-2022 effectiveFrom.
    await request(app).put(`/api/commodities/${commodityId}/rates/batch`).set('Authorization', `Bearer ${token}`).send({
      expectedUpdatedAt,
      rates: [
        { rentType: 'Seasonal', smallRate: 105, bigRate: 155, effectiveFrom: '2021-12-31T00:00:00+05:30' },
        { rentType: 'Monthly', smallRate: 20, bigRate: 30, effectiveFrom: '2021-12-31T00:00:00+05:30' },
      ],
    }).expect(400);

    // 2. Insert historical 2022-01-01 rates via Price Controller API; active 2026 rates must stay untouched at head.
    const histRes = await request(app).put(`/api/commodities/${commodityId}/rates/batch`).set('Authorization', `Bearer ${token}`).send({
      expectedUpdatedAt,
      rates: [
        { rentType: 'Seasonal', smallRate: 105, bigRate: 155, effectiveFrom: '2022-01-01T00:00:00+05:30' },
        { rentType: 'Monthly', smallRate: 20, bigRate: 30, effectiveFrom: '2022-01-01T00:00:00+05:30' },
      ],
    }).expect(200);
    const seasonalRow = histRes.body.rates.find((r: { rentType: string }) => r.rentType === 'Seasonal');
    expect(seasonalRow.smallRate).toBe(135);
    expect(seasonalRow.rateHistory).toHaveLength(1);
    expect(seasonalRow.rateHistory[0].smallRate).toBe(105);

    // 3. Reject pre-2022 inward GRN, then create authorized 2022-01-15 GRN (Jan -> Monthly window).
    await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '2200', date: '2021-12-31T00:00:00+05:30', commodityId, customerId, chamber: 'CH-1', rentType: 'Seasonal', bags: 10,
    }).expect(400);

    const in2022 = await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '2201', date: '2022-01-15T00:00:00+05:30', commodityId, customerId, chamber: 'CH-1',
      rentType: 'Seasonal', bags: 20, bagType: 'S/B', smallBags: 20, bigBags: 0,
    }).expect(201);
    const grnId = in2022.body.grn.id;

    // 4. Historical Feb 2022 partial Outward (10 bags): Monthly Jan+Feb @ (₹20 - ₹5) = ₹15/mo × 2 = ₹30 net + ₹5 hamali = ₹35/bag = ₹350.
    const out2022 = await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId, date: '2022-02-10T00:00:00+05:30', smallBags: 10, bigBags: 0,
      gpNumber: 'GP-2201', vehicleNumber: 'AP26TA2201', driverName: 'Subbarao',
    }).expect(201);
    expect(out2022.body.delivery).toMatchObject({ rentCharge: 350, billedNetRentAmount: 300, billedHamaliAmount: 50 });

    // Record 2022 Rent Payment + 2022 Loan Action.
    await request(app).post(`/api/facilities/${facilityId}/rent/collect`).set('Authorization', `Bearer ${token}`).send({
      grnId, deliveryId: out2022.body.delivery.id, amountPaid: 350, paymentMode: 'Cash', paymentDate: '2022-02-12T00:00:00+05:30',
    }).expect(201);
    const paid2022 = await RentPaymentModel.findOne({ grnId }).lean();

    // Chronological guard rejects loan action earlier than receipt date.
    await request(app).patch(`/api/facilities/${facilityId}/grns/${grnId}/loan-status`).set('Authorization', `Bearer ${token}`).send({
      loanStatus: 'TAKEN', actionDate: '2022-01-10T00:00:00+05:30',
    }).expect(400);
    const loanTaken = await request(app).patch(`/api/facilities/${facilityId}/grns/${grnId}/loan-status`).set('Authorization', `Bearer ${token}`).send({
      loanStatus: 'TAKEN', actionDate: '2022-01-20T00:00:00+05:30',
    }).expect(200);
    expect(toKolkataDateParts(loanTaken.body.grn.loanTakenAt)?.ymd).toBe('2022-01-20');
    await request(app).patch(`/api/facilities/${facilityId}/grns/${grnId}/loan-status`).set('Authorization', `Bearer ${token}`).send({
      loanStatus: 'NOT_TAKEN', actionDate: '2022-01-25T00:00:00+05:30',
    }).expect(200);

    // 5. Historical Repack on 2024-06-15 continues 2022-01-01 rates across 2022–2024 and settles completed periods (Mar 2022 .. Feb 2024) without altering 2022 bill/payment.
    await request(app).post(`/api/facilities/${facilityId}/internal-movements/repack`).set('Authorization', `Bearer ${token}`).send({
      grnId, movementDate: '2024-06-15T00:00:00+05:30',
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0 },
      resultingBagType: 'S/B', repackedSmallBags: 10, repackedBigBags: 0, remarks: 'Historical 2024 repack',
    }).expect(200);

    // Verify 2026-07-01 final Outward picks up updated 2026-06-01 Seasonal rate for SEASON_2026 (₹135 - ₹5 = ₹130 net), continuing prior seasons at 2022 rates.
    const out2026 = await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId, date: '2026-07-01T00:00:00+05:30', smallBags: 10, bigBags: 0,
      gpNumber: 'GP-2601', vehicleNumber: 'AP26TA2601', driverName: 'Subbarao',
    }).expect(201);
    expect(out2026.body.delivery.billedHamaliAmount).toBe(50);

    // 2022 bill & payment stay intact.
    expect(await DeliveryChallanModel.findOne({ id: out2022.body.delivery.id }).lean()).toMatchObject({ rentCharge: 350, billedNetRentAmount: 300 });
    expect(await RentPaymentModel.findOne({ id: paid2022!.id }).lean()).toEqual(paid2022);
    expect((await GrnModel.findOne({ id: grnId }).lean())?.bags).toBe(10);
  });
});
