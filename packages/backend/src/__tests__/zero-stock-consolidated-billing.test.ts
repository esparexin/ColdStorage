import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { resetAllFinancialCollections } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-zero-stock-cons';

describe('Real API: Unclassified 4-Bucket Summary, Non-Blocking Pending Rent, Zero-Stock Consolidated Billing & Loan Hold', () => {
  let token: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token } = await seedAuth({
      userId: 'usr-zero-cons', username: 'zero.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedFacility({ id: facilityId, code: 'ZSC', name: 'Zero Stock Billing Facility' });
    customerId = await seedCustomer({ id: 'cust-zsc', facilityId, name: 'Balaji Traders' });
    const comm = await CommodityModel.create({
      id: 'cmd-zsc-mirchi', name: 'Mirchi ZSC', normalizedName: 'mirchi zsc',
      seasonDuration: 'Seasonal', isActive: true, isHamaliApplicable: true, hamaliRate: 5,
    });
    commodityId = comm.id;
    await CommodityRateModel.create([
      { id: 'cr-zsc-s', commodityId, rentType: 'Seasonal', effectiveFrom: new Date('2024-01-01'), smallRate: 135, bigRate: 225, isActive: true },
      { id: 'cr-zsc-m', commodityId, rentType: 'Monthly', effectiveFrom: new Date('2024-01-01'), smallRate: 30, bigRate: 45, isActive: true },
    ]);
  });

  it('tracks unclassified stock, allows Outward with pending rent, preserves consolidated billing at zero stock, and enforces Loan Hold', async () => {
    // 1. Unclassified Inward GRN (10 bags)
    const inRes = await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '4000', date: '2026-04-05T00:00:00+05:30', commodityId, customerId, chamber: 'Ch 2', rentType: 'Seasonal', bags: 10,
    }).expect(201);
    const grnId = inRes.body.grn.id;

    const invRes = await request(app).get(`/api/facilities/${facilityId}/grns/${grnId}/inventory-summary`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(invRes.body.summary).toMatchObject({
      grnId, totalBags: 10, availableSmallBags: 0, availableBigBags: 0, availableHybridBags: 0, availableUnclassifiedBags: 10,
    });

    // Customer rollup counts 10 unclassified bags cleanly without undercounting
    const custInv = await request(app).get(`/api/facilities/${facilityId}/inventory/customer/${customerId}`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(custInv.body.summary).toMatchObject({ totalReceivedBags: 10, remainingBags: 10, netDeliveredBags: 0 });

    // 2. First partial Outward (3S + 2B = 5 bags) with unpaid rent
    await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId, date: '2026-04-15T00:00:00+05:30', smallBags: 3, bigBags: 2,
      gpNumber: 'GP-4001', vehicleNumber: 'AP26TA4001', driverName: 'Ramesh',
    }).expect(201);

    const midRent = await request(app).get(`/api/facilities/${facilityId}/rent/grn/${grnId}`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(midRent.body.remainingBalance).toBeGreaterThan(0);

    // 3. Pending rent must NOT block second/final Outward (2S + 3B = 5 bags -> 0 remaining stock)
    await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId, date: '2026-04-20T00:00:00+05:30', smallBags: 2, bigBags: 3,
      gpNumber: 'GP-4002', vehicleNumber: 'AP26TA4002', driverName: 'Ramesh',
    }).expect(201);

    // Zero-stock GRN has 0 closingBags, yet remains billable in rent summaries until paid
    const summariesRes = await request(app).get(`/api/facilities/${facilityId}/rent/summaries`)
      .set('Authorization', `Bearer ${token}`).expect(200);
    const zeroSummary = summariesRes.body.summaries.find((s: { grnId: string }) => s.grnId === grnId);
    expect(zeroSummary).toMatchObject({ remainingBags: 0, paymentStatus: 'Not Settled' });
    expect(zeroSummary.deliveryBills).toHaveLength(2);
    const expectedGrandTotal = zeroSummary.remainingBalance;
    expect(expectedGrandTotal).toBeGreaterThan(0);

    // 4. Consolidated settlement pays all pending zero-stock bills in one transaction and closes the GRN
    const payRes = await request(app).post(`/api/facilities/${facilityId}/rent/collect`).set('Authorization', `Bearer ${token}`).send({
      grnId, isConsolidated: true, amountPaid: expectedGrandTotal, paymentMode: 'Cash', paymentDate: '2026-04-25T00:00:00+05:30',
    }).expect(201);
    expect(payRes.body.summary).toMatchObject({ remainingBags: 0, remainingBalance: 0, paymentStatus: 'Settled' });
    expect((await GrnModel.findOne({ id: grnId }).lean())?.status).toBe('CLOSED');

    // 5. Loan Hold strictly blocks Outward until cleared
    const loanGrnRes = await request(app).post(`/api/facilities/${facilityId}/grns`).set('Authorization', `Bearer ${token}`).send({
      grnNumber: '4002', date: '2026-04-10T00:00:00+05:30', commodityId, customerId, chamber: 'Ch 2', rentType: 'Seasonal', bags: 5,
      isBondForLoan: true, loanStatus: 'TAKEN',
    }).expect(201);
    const loanGrnId = loanGrnRes.body.grn.id;

    const blockedRes = await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId: loanGrnId, date: '2026-04-12T00:00:00+05:30', smallBags: 5, bigBags: 0,
      gpNumber: 'GP-4003', vehicleNumber: 'AP26TA4003', driverName: 'Ramesh',
    }).expect(400);
    expect(blockedRes.body.error).toMatch(/loan hold/i);

    await request(app).patch(`/api/facilities/${facilityId}/grns/${loanGrnId}/loan-status`).set('Authorization', `Bearer ${token}`).send({
      loanStatus: 'CLEARED', actionDate: '2026-04-13T00:00:00+05:30',
    }).expect(200);
    await request(app).post(`/api/facilities/${facilityId}/deliveries`).set('Authorization', `Bearer ${token}`).send({
      grnId: loanGrnId, date: '2026-04-14T00:00:00+05:30', smallBags: 5, bigBags: 0,
      gpNumber: 'GP-4004', vehicleNumber: 'AP26TA4004', driverName: 'Ramesh',
    }).expect(201);
  });
});
