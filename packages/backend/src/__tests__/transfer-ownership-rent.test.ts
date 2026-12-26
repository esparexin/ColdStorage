import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-transfer-rent';

describe('Transfer Ownership: Monthly & Seasonal Rent Accrual (Phase 2)', () => {
  const originalHistoricalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let adminToken: string;
  let customerA: string;
  let customerB: string;
  let commodityId: string;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-transfer-admin', username: 'transfer.admin', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(async () => {
    if (originalHistoricalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalHistoricalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetStockCollections();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'TRF', name: 'Transfer Rent Facility' });
    customerA = await seedCustomer({ id: 'cust-trf-a', facilityId, name: 'Farmer Ramesh' });
    customerB = await seedCustomer({ id: 'cust-trf-b', facilityId, name: 'Trader Suresh' });
    const cmd = await CommodityModel.create({ id: 'cmd-wheat', name: 'Wheat', normalizedName: 'wheat', isActive: true });
    commodityId = cmd.id;
    await CommodityRateModel.create({
      id: 'crt-trf', commodityId, rentType: 'Monthly', effectiveFrom: new Date('2025-01-01'), smallRate: 10, bigRate: 10, isActive: true,
    });
  });

  it('bills two completed months and leaves the third active', async () => {
    // Inward 65 days ago: 100 bags @ ₹10/bag/month
    const inwardDate = new Date();
    inwardDate.setDate(inwardDate.getDate() - 65);

    const monthlyGrn = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Ramesh',
      commodityId, commodityName: 'Wheat', chamber: 'CH-01', bags: 100,
      rentType: 'Monthly', rentAmount: 0, date: inwardDate, grnNumber: 'GRN-26-27-0091',
    });
    await GrnModel.updateOne({ id: monthlyGrn }, { $set: { bagPrice: 10 } });

    const transferDate = new Date();

    // 1. Transfer without immediate payment succeeds under Pay Later and generates rent bill against transferee
    const unRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId: monthlyGrn, newCustomerId: customerB, movementDate: transferDate, remarks: 'Transfer monthly lot with accrued rent' });

    expect(unRes.status).toBe(200);
    expect(unRes.body.success).toBe(true);
    const challan = await DeliveryChallanModel.findOne({ grnId: monthlyGrn, status: 'ISSUED' }).lean();
    expect(challan).toBeDefined();
    expect(challan?.customerId).toBe(customerB);
    expect(challan?.rentCharge).toBe(2000);

    // 2. Full settlement succeeds atomically
    const monthlyGrn2 = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Ramesh',
      commodityId, commodityName: 'Wheat', chamber: 'CH-01', bags: 100,
      rentType: 'Monthly', rentAmount: 0, date: inwardDate, grnNumber: 'GRN-26-27-0091-B',
    });
    await GrnModel.updateOne({ id: monthlyGrn2 }, { $set: { bagPrice: 10 } });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: monthlyGrn2, newCustomerId: customerB, movementDate: transferDate,
        remarks: 'Transfer monthly lot with accrued rent', paymentDecision: 'SETTLE_NOW',
        settlementDetails: { amountPaid: 2000, paymentMode: 'Cash', paymentNotes: 'Settled by Ramesh at transfer' },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.grn.customerId).toBe(customerB);
    expect(res.body.payment).toBeDefined();
    expect(res.body.payment.amountPaid).toBe(2000);
    expect(res.body.payment.receiptNumber).toMatch(/^RRCPT-\d{2}-\d{2}-\d{4}$/);
    expect(res.body.movement.financialSnapshot.rentAmount).toBe(2000);
    expect(res.body.movement.financialSnapshot.totalPaid).toBe(2000);
    expect(res.body.movement.financialSnapshot.remainingBalance).toBe(0);
    expect(res.body.movement.financialSnapshot.paymentStatus).toBe('Settled');

    const updated = await GrnModel.findOne({ id: monthlyGrn2 }).lean().exec();
    expect(updated?.customerId).toBe(customerB);
    expect(updated?.remarks).toContain('Settled at transfer: ₹2000');
    expect(updated?.remarks).toContain(res.body.payment.receiptNumber);
  });

  it('bills the completed three-month base to the selected owner', async () => {
    const seasonalGrn = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Ramesh',
      commodityId, commodityName: 'Wheat', chamber: 'CH-01', bags: 200,
      rentType: 'Seasonal_3M', date: new Date('2026-04-01'), rentAmount: 0, grnNumber: 'GRN-26-27-0092',
    });
    await GrnModel.updateOne({ id: seasonalGrn }, { $set: { bagPrice: 15 } });

    // 1. Transfer without immediate payment succeeds under Pay Later and generates rent bill against transferee
    const unRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId: seasonalGrn, newCustomerId: customerB, movementDate: new Date('2026-07-02'), remarks: 'Transfer seasonal lot to new owner' });

    expect(unRes.status).toBe(200);
    expect(unRes.body.success).toBe(true);
    const challan = await DeliveryChallanModel.findOne({ grnId: seasonalGrn, status: 'ISSUED' }).lean();
    expect(challan).toBeDefined();
    expect(challan?.customerId).toBe(customerB);
    expect(challan?.rentCharge).toBe(3000);

    // 2. Full settlement succeeds atomically
    const seasonalGrn2 = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Ramesh',
      commodityId, commodityName: 'Wheat', chamber: 'CH-01', bags: 200,
      rentType: 'Seasonal_3M', date: new Date('2026-04-01'), rentAmount: 0, grnNumber: 'GRN-26-27-0092-B',
    });
    await GrnModel.updateOne({ id: seasonalGrn2 }, { $set: { bagPrice: 15 } });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: seasonalGrn2, newCustomerId: customerB, movementDate: new Date('2026-07-02'),
        remarks: 'Transfer seasonal lot to new owner', paymentDecision: 'SETTLE_NOW',
        settlementDetails: { amountPaid: 3000, paymentMode: 'UPI', paymentNotes: 'Settled full season dues' },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.payment).toBeDefined();
    expect(res.body.payment.amountPaid).toBe(3000);
    expect(res.body.movement.financialSnapshot.rentAmount).toBe(3000);
    expect(res.body.movement.financialSnapshot.totalPaid).toBe(3000);
    expect(res.body.movement.financialSnapshot.remainingBalance).toBe(0);
    expect(res.body.movement.financialSnapshot.paymentStatus).toBe('Settled');

    const updated = await GrnModel.findOne({ id: seasonalGrn }).lean().exec();
    expect(updated?.customerId).toBe(customerB);
    expect(updated?.rentAmount).toBe(0);
  });

  it('settles outstanding rent during ownership transfer with receipt generation (SETTLE_NOW)', async () => {
    const seasonalGrn = await seedGrn({
      facilityId,
      customerId: customerA,
      customerName: 'Farmer Ramesh',
      commodityId,
      commodityName: 'Wheat',
      chamber: 'CH-01',
      bags: 100,
      rentType: 'Seasonal_3M', date: new Date('2026-04-01'),
      rentAmount: 0,
      grnNumber: 'GRN-26-27-0093',
    });
    await GrnModel.updateOne({ id: seasonalGrn }, { $set: { bagPrice: 25 } });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: seasonalGrn,
        newCustomerId: customerB,
        movementDate: new Date('2026-07-02'),
        remarks: 'Transfer lot with full rent settlement',
        paymentDecision: 'SETTLE_NOW',
        settlementDetails: {
          amountPaid: 2500,
          paymentMode: 'Cash',
          paymentNotes: 'Settled by seller before transfer',
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.payment).toBeDefined();
    expect(res.body.payment.amountPaid).toBe(2500);
    expect(res.body.payment.receiptNumber).toMatch(/^RRCPT-\d{2}-\d{2}-\d{4}$/);
    expect(res.body.movement.financialSnapshot.remainingBalance).toBe(0);
    expect(res.body.movement.financialSnapshot.paymentStatus).toBe('Settled');
    expect(res.body.movement.financialSnapshot.rentState).toBe('SETTLED');

    const updated = await GrnModel.findOne({ id: seasonalGrn }).lean().exec();
    expect(updated?.customerId).toBe(customerB);
    expect(updated?.remarks).toContain('Settled at transfer: ₹2500');
    expect(updated?.remarks).toContain(res.body.payment.receiptNumber);
  });
});
