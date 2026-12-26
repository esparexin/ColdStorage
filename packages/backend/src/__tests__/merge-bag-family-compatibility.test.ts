import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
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
const facilityId = 'fac-merge-bag-family';

describe('Merge without repacking: Hybrid vs S/B bag-type family compatibility', () => {
  let adminToken: string;
  let customerA: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-bag-family',
      username: 'merge.bagfamily',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await CommodityRateModel.create([
      { id: 'crt-mbf-s', commodityId: 'cmd-mbf', rentType: 'Seasonal', smallRate: 10, bigRate: 15, isActive: true },
      { id: 'crt-mbf-m', commodityId: 'cmd-mbf', rentType: 'Monthly', smallRate: 5, bigRate: 8, isActive: true },
    ]);
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'MBF', name: 'Bag Family Facility' });
    customerA = await seedCustomer({ id: 'cust-mbf-a', facilityId, name: 'Farmer Family' });
    const cmd = await CommodityModel.create({
      id: 'cmd-mbf', name: 'Family Chilli', normalizedName: 'family chilli', isActive: true,
    });
    commodityId = cmd.id;
  });

  async function postMerge(body: Record<string, unknown>) {
    return request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
  }

  it('blocks mixing Hybrid target with S/B source without repacking, and allows Consolidated Repack', async () => {
    const hybridTarget = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Family', commodityId,
      commodityName: 'Family Chilli', chamber: 'CH-01', bags: 100, bagType: 'Hybrid', bagPrice: 20,
      smallBags: 100, bigBags: 0, rentAmount: 2000, grnNumber: 'GRN-MBF-H1',
    });
    const sbSource = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Family', commodityId,
      commodityName: 'Family Chilli', chamber: 'CH-02', bags: 50, bagType: 'S+B',
      smallBags: 30, bigBags: 20, rentAmount: 1000, grnNumber: 'GRN-MBF-SB1',
    });

    const blocked = await postMerge({
      targetGrnId: hybridTarget, sourceGrnIds: [sbSource], movementDate: new Date(),
      remarks: 'Hybrid target + S/B source without repack must fail',
    });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error).toContain('Cannot merge Hybrid and S/B lots without repacking');
    expect((await GrnModel.findOne({ id: hybridTarget }).lean().exec())?.bags).toBe(100);
    expect((await GrnModel.findOne({ id: sbSource }).lean().exec())?.status).toBe('OPEN');

    const consolidated = await postMerge({
      targetGrnId: hybridTarget, sourceGrnIds: [sbSource], movementDate: new Date(),
      remarks: 'Resolved via Consolidated Repack during Merge',
      isRepackSelected: true, sourceBagCategory: 'Hybrid', repackedBagCount: 150, repackBagPrice: 12,
    });
    expect(consolidated.status).toBe(200);
    expect(consolidated.body.targetGrn).toMatchObject({ bags: 150, bagType: 'Hybrid' });
  });

  it('allows merging homogeneous Hybrid + Hybrid without repacking', async () => {
    const hybridTarget = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Family', commodityId,
      commodityName: 'Family Chilli', chamber: 'CH-01', bags: 80, bagType: 'Hybrid', bagPrice: 20,
      smallBags: 80, bigBags: 0, rentAmount: 1600, grnNumber: 'GRN-MBF-H2',
    });
    const hybridSource = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Family', commodityId,
      commodityName: 'Family Chilli', chamber: 'CH-02', bags: 40, bagType: 'Hybrid', bagPrice: 30,
      smallBags: 40, bigBags: 0, rentAmount: 800, grnNumber: 'GRN-MBF-H3',
    });

    await GrnModel.updateOne({ id: hybridTarget }, { $unset: { bagPrice: 1 } });
    const missing = await postMerge({
      targetGrnId: hybridTarget, sourceGrnIds: [hybridSource], movementDate: new Date(), remarks: 'Missing target agreement',
    });
    expect(missing.status).toBe(400);
    expect((await GrnModel.findOne({ id: hybridSource }).lean())?.status).toBe('OPEN');
    await GrnModel.updateOne({ id: hybridTarget }, { $set: { bagPrice: 20 } });
    const merged = await postMerge({
      targetGrnId: hybridTarget, sourceGrnIds: [hybridSource], movementDate: new Date(),
      remarks: 'Homogeneous Hybrid merge without repack', targetBagPrice: 99,
    });
    expect(merged.status).toBe(200);
    expect(merged.body.targetGrn).toMatchObject({ bags: 120, bagType: 'Hybrid', bagPrice: 20, activeNetRent: 2400 });
  });
});
