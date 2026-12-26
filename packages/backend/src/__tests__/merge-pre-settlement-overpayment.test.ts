import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-merge-overpay';

describe('GRN Merge Pre-Settlement Overpayment Guard', () => {
  const originalHistoricalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let adminToken: string;
  let customerA: string;
  let commodityId: string;
  let targetId: string;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-merge-overpay',
      username: 'merge.overpay',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(async () => {
    if (originalHistoricalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalHistoricalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await CommodityRateModel.create([{ id: 'crt-cmd-mop-onion-s', commodityId: 'cmd-mop-onion', rentType: 'Seasonal', effectiveFrom: new Date('2026-01-01'), smallRate: 10, bigRate: 15, isActive: true }, { id: 'crt-cmd-mop-onion-m', commodityId: 'cmd-mop-onion', rentType: 'Monthly', effectiveFrom: new Date('2026-01-01'), smallRate: 10, bigRate: 15, isActive: true }]);
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'MOP', name: 'Merge Overpay Facility' });
    customerA = await seedCustomer({ id: 'cust-mop', facilityId, name: 'Farmer Overpay Test' });
    const cmd = await CommodityModel.create({
      id: 'cmd-mop-onion',
      name: 'Onion',
      normalizedName: 'onion',
      isActive: true,
      defaultBagType: 'S',
    });
    commodityId = cmd.id;
    targetId = await seedGrn({
      facilityId,
      customerId: customerA,
      customerName: 'Farmer Overpay Test',
      commodityId,
      commodityName: 'Onion',
      chamber: 'CH-01',
      bags: 100,
      bagType: 'S',
      rentAmount: 1000,
      grnNumber: 'GRN-MOP-TARGET', date: new Date('2026-04-01'),
    });
  });

  it('rejects merge when sourcePaymentAmount exceeds remaining rent balance', async () => {
    // Source GRN has 40 bags, rentAmount ₹400
    const sourceId = await seedGrn({
      facilityId,
      customerId: customerA,
      customerName: 'Farmer Overpay Test',
      commodityId,
      commodityName: 'Onion',
      chamber: 'CH-01',
      bags: 40,
      bagType: 'S',
      rentAmount: 400,
      grnNumber: 'GRN-MOP-SRC-01',
    });

    // Attempt merge with sourcePaymentAmount = 500 (exceeds remaining balance of ₹400)
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId: targetId,
        sourceGrnIds: [sourceId],
        movementDate: new Date(),
        sourcePaymentAmount: 500,
        sourcePaymentMode: 'Cash',
        remarks: 'Overpayment test merge',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/exceeds remaining rent balance of ₹400/);

    // Verify atomicity: no payment was recorded and source GRN remains OPEN
    const payments = await RentPaymentModel.find({ facilityId, grnId: sourceId }).lean();
    expect(payments).toHaveLength(0);

    const sourceGrn = await GrnModel.findOne({ id: sourceId }).lean();
    expect(sourceGrn?.status).toBe('OPEN');
  });

  it('accepts exact source pre-settlement payment during merge and updates financial records', async () => {
    // Source GRN has 50 bags, rentAmount ₹500
    const sourceId = await seedGrn({
      facilityId,
      customerId: customerA,
      customerName: 'Farmer Overpay Test',
      commodityId,
      commodityName: 'Onion',
      chamber: 'CH-01',
      bags: 50,
      bagType: 'S',
      rentAmount: 0, bagPrice: 10, rentType: 'Seasonal', date: new Date('2026-02-01'),
      grnNumber: 'GRN-MOP-SRC-02',
    });

    // Merge with exact sourcePaymentAmount = 500
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId: targetId,
        sourceGrnIds: [sourceId],
        movementDate: new Date('2026-06-05'),
        sourcePaymentAmount: 500,
        sourcePaymentMode: 'Cash',
        remarks: 'Exact pre-settlement merge',
      });

    expect(res.status, JSON.stringify(res.body)).toBe(200);

    // Verify payment was recorded
    const payments = await RentPaymentModel.find({ facilityId, grnId: sourceId }).lean();
    expect(payments).toHaveLength(1);
    expect(payments[0].amountPaid).toBe(500);

    // Verify source GRN is CLOSED with settled status
    const sourceGrn = await GrnModel.findOne({ id: sourceId }).lean();
    expect(sourceGrn?.status).toBe('CLOSED');
    expect(sourceGrn?.remarks).toContain('Status: Settled');
  });

  it('resolves multi-source unverified lots with sourceConfirmations and settles payment cleanly', async () => {
    const seasonalTargetId = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Overpay Test',
      commodityId, commodityName: 'Onion', chamber: 'CH-01', bags: 100, bagType: 'S',
      rentAmount: 1000, grnNumber: 'GRN-MOP-TARGET-S26', date: new Date('2026-03-10'),
    });
    // 2 unverified Feb 2026 source GRNs (1 completed monthly extension period before Mar-Dec Season 2026) with rentAmount: 0
    const src1 = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Overpay Test',
      commodityId, commodityName: 'Onion', chamber: 'CH-01', bags: 10,
      bagType: 'S/B', smallBags: 5, bigBags: 5, rentAmount: 0,
      grnNumber: 'GRN-MOP-MULTI-01', date: new Date('2026-02-10'),
    });
    const src2 = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Overpay Test',
      commodityId, commodityName: 'Onion', chamber: 'CH-01', bags: 10,
      bagType: 'S/B', smallBags: 5, bigBags: 5, rentAmount: 0,
      grnNumber: 'GRN-MOP-MULTI-02', date: new Date('2026-02-10'),
    });
    await GrnModel.updateMany({ id: { $in: [src1, src2] } }, { $set: { isCompositionVerified: false, rentAmount: 0 } });

    // Small rate = 10, Big rate = 15. For 5 small + 5 big = 50 + 75 = 125 completed Feb rent per source.
    // 2 sources * 125 = 250 total.
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId: seasonalTargetId,
        sourceGrnIds: [src1, src2],
        movementDate: new Date(),
        repackedSmallBags: 10,
        repackedBigBags: 10,
        sourcePaymentAmount: 250,
        sourcePaymentMode: 'Cash',
        sourceConfirmations: {
          [src1]: { smallBags: 5, bigBags: 5, category: 'S/B' },
          [src2]: { smallBags: 5, bigBags: 5, category: 'S/B' },
        },
        remarks: 'Multi-source confirmation pre-settlement',
      });

    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const payments1 = await RentPaymentModel.find({ facilityId, grnId: src1 }).lean();
    const payments2 = await RentPaymentModel.find({ facilityId, grnId: src2 }).lean();
    expect(payments1).toHaveLength(1);
    expect(payments2).toHaveLength(1);
    expect(payments1[0].amountPaid + payments2[0].amountPaid).toBe(250);

    const s1 = await GrnModel.findOne({ id: src1 }).lean();
    const s2 = await GrnModel.findOne({ id: src2 }).lean();
    expect(s1?.status).toBe('CLOSED');
    expect(s2?.status).toBe('CLOSED');
    expect(s1?.isCompositionVerified).toBe(true);
    expect(s2?.isCompositionVerified).toBe(true);
  });
});
