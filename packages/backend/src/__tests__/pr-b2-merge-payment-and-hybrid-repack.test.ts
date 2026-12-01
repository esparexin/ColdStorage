import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentPaymentModel } from '../database/models/rent-payment.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-pr-b2';

describe('PR B2: Merge payment validation order and Hybrid sourceQuantity repack', { timeout: 35000 }, () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-prb2-admin',
      username: 'prb2.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(async () => {
    if (originalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetStockCollections();
    await seedOrganizationSettings();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'PRB2', name: 'PR B2 Facility' });
    customerId = await seedCustomer({ id: 'cust-prb2-1', facilityId, name: 'Farmer B2' });
    const commodity = await CommodityModel.create({
      id: 'cmd-prb2-chilli',
      name: 'Chilli B2',
      normalizedName: 'chilli b2',
      isHamaliApplicable: true,
      hamaliRate: 6,
      isActive: true,
    });
    commodityId = commodity.id;
    await seedControllerRates(commodityId, { small: 30, big: 50 }, { small: 10, big: 15 });
  });

  it('rejects overpayment during repack merge instead of draining onto target intake Hamali', async () => {
    const targetGrnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B2',
      commodityId,
      commodityName: 'Chilli B2',
      chamber: 'CH-01',
      bags: 100,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 3000,
      date: new Date('2026-04-01'),
    });
    const sourceGrnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B2',
      commodityId,
      commodityName: 'Chilli B2',
      chamber: 'CH-02',
      bags: 20,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 400,
      date: new Date('2026-04-01'),
    });

    // Repack hamali = 20 * 6 = 120; source due = 600 + 120 = 720. Total = 840.
    // Sending 900 exceeds combined total due and must fail without creating any payment or repack challan.
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId,
        sourceGrnIds: [sourceGrnId],
        movementDate: new Date('2026-06-15'),
        isRepackSelected: true,
        sourcePaymentAmount: 900,
        sourcePaymentMode: 'Cash',
        remarks: 'Overpayment test with hamali target',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/exceeds total remaining rent balance/);
    expect(await RentPaymentModel.countDocuments({ facilityId }).exec()).toBe(0);
    expect(await DeliveryChallanModel.countDocuments({ facilityId, id: /^del-rpk-/ }).exec()).toBe(0);
    expect((await GrnModel.findOne({ id: sourceGrnId }).lean().exec())?.status).toBe('OPEN');
  });

  it('rejects multi-source overpayment when target GRN has hamali-applicable commodity', async () => {
    const targetGrnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B2',
      commodityId,
      commodityName: 'Chilli B2',
      chamber: 'CH-01',
      bags: 100,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 3000,
      date: new Date('2026-04-01'),
    });
    const src1 = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B2',
      commodityId,
      commodityName: 'Chilli B2',
      chamber: 'CH-02',
      bags: 20,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 500,
      date: new Date('2026-04-01'),
    });
    const src2 = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B2',
      commodityId,
      commodityName: 'Chilli B2',
      chamber: 'CH-03',
      bags: 20,
      bagType: 'S',
      rentType: 'Seasonal',
      rentAmount: 500,
      date: new Date('2026-04-01'),
    });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId,
        sourceGrnIds: [src1, src2],
        movementDate: new Date('2026-06-15'),
        sourcePaymentAmount: 1600,
        sourcePaymentMode: 'Cash',
        remarks: 'Multi-source overpayment with hamali target',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/exceeds total remaining rent balance/);
    expect(await RentPaymentModel.countDocuments({ facilityId }).exec()).toBe(0);
    expect((await GrnModel.findOne({ id: src1 }).lean().exec())?.status).toBe('OPEN');
  });

  it('uses Hybrid sourceQuantity as total surviving bags when repacking during merge', async () => {
    const targetGrnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B2',
      commodityId,
      commodityName: 'Chilli B2',
      chamber: 'CH-01',
      bags: 100,
      bagType: 'S/B',
      smallBags: 60,
      bigBags: 40,
      rentType: 'Seasonal',
      rentAmount: 3000,
      date: new Date('2026-04-01'),
    });
    const sourceGrnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer B2',
      commodityId,
      commodityName: 'Chilli B2',
      chamber: 'CH-02',
      bags: 20,
      bagType: 'S',
      smallBags: 20,
      bigBags: 0,
      rentType: 'Seasonal',
      rentAmount: 600,
      date: new Date('2026-04-01'),
    });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId,
        sourceGrnIds: [sourceGrnId],
        movementDate: new Date('2026-06-15'),
        isRepackSelected: true,
        sourceBagCategory: 'Hybrid',
        sourceQuantity: 60,
        sourceBagPrice: 30,
        remarks: 'Hybrid repack using sourceQuantity',
      });

    expect(res.status).toBe(200);
    const updatedTarget = await GrnModel.findOne({ id: targetGrnId }).lean().exec();
    expect(updatedTarget?.bagType).toBe('Hybrid');
    expect(updatedTarget?.bags).toBe(60);
    expect(updatedTarget?.smallBags).toBe(0);
    expect(updatedTarget?.bigBags).toBe(0);
  });
});
