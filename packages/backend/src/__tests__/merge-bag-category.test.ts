import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { deliveryService } from '../modules/delivery/delivery.service.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';
const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-mov-bagcat';
describe('Internal Move bag-category confirmation (outward SSOT)', () => {
  const originalHistoricalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let adminToken: string;
  let customerA: string;
  let commodityId: string;
  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-mov-bagcat', username: 'mov.bagcat', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });
  afterAll(async () => {
    if (originalHistoricalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalHistoricalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });
  async function seedPair(opts?: { targetBagType?: 'S' | 'B' | 'S+B' | 'Hybrid'; sourceBags?: number; sourceBagType?: 'S' | 'B' | 'S+B' | 'Hybrid'; smallBags?: number; bigBags?: number; targetDate?: Date; sourceDate?: Date }) {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await CommodityRateModel.create([{ id: 'crt-cmd-bagcat-s', commodityId: 'cmd-bagcat', rentType: 'Seasonal', effectiveFrom: new Date('2025-01-01'), smallRate: 10, bigRate: 15, isActive: true }, { id: 'crt-cmd-bagcat-m', commodityId: 'cmd-bagcat', rentType: 'Monthly', effectiveFrom: new Date('2025-01-01'), smallRate: 10, bigRate: 15, isActive: true }]);
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'MOVBC', name: 'BagCat Facility' });
    customerA = await seedCustomer({ id: 'cust-bc-a', facilityId, name: 'Farmer Bagcat' });
    const cmd = await CommodityModel.create({ id: 'cmd-bagcat', name: 'Bagcat Paddy', normalizedName: 'bagcat paddy', isActive: true });
    commodityId = cmd.id;
    const tType = opts?.targetBagType ?? 'S';
    const target = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Bagcat', commodityId,
      commodityName: 'Bagcat Paddy', chamber: 'CH-01', bags: 100, bagType: tType, bagPrice: tType === 'Hybrid' ? 20 : null,
      smallBags: tType === 'Hybrid' ? 100 : undefined, bigBags: tType === 'Hybrid' ? 0 : undefined,
      rentAmount: 2000, grnNumber: 'GRN-BC-0100', date: opts?.targetDate,
    });
    const sType = opts?.sourceBagType ?? 'S';
    const source = await seedGrn({
      facilityId, customerId: customerA, customerName: 'Farmer Bagcat', commodityId,
      commodityName: 'Bagcat Paddy', chamber: 'CH-02', bags: opts?.sourceBags ?? 50,
      bagType: sType, smallBags: opts?.smallBags ?? (sType === 'Hybrid' ? (opts?.sourceBags ?? 50) : undefined), bigBags: opts?.bigBags ?? (sType === 'Hybrid' ? 0 : undefined),
      rentAmount: 1000, grnNumber: 'GRN-BC-0050', date: opts?.sourceDate,
    });
    return { target, source };
  }
  async function postMerge(body: Record<string, unknown>) {
    return request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
  }

  it('expresses Small-only through the S/B split (no separate option)', async () => {
    const { target, source } = await seedPair();
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Small-only via split merge', sourceBagCategory: 'Small & Big',
      repackedSmallBags: 50, repackedBigBags: 0,
    });
    expect(res.status).toBe(200);
    expect(res.body.targetGrn.bags).toBe(150);
    expect(res.body.movement.smallBagsMoved).toBe(50);
    expect(res.body.movement.bigBagsMoved).toBe(0);
    expect(res.body.movement.sourceBagCategory).toBe('Small & Big');
  });

  it('allocates Hybrid splits with the shared fill-small-first allocator', async () => {
    const { allocateHybridSplit } = await import('@cold-storage/contracts');
    const { target, source } = await seedPair({ targetBagType: 'Hybrid', sourceBags: 50, sourceBagType: 'S+B', smallBags: 30, bigBags: 20 });
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Hybrid parity merge', sourceBagCategory: 'Hybrid',
      sourceQuantity: 50, sourceBagPrice: 12,
    });
    expect(res.status).toBe(200);
    expect({ smallBags: res.body.movement.smallBagsMoved, bigBags: res.body.movement.bigBagsMoved }).toEqual({
      smallBags: allocateHybridSplit(30, 20, 50).smallBags,
      bigBags: allocateHybridSplit(30, 20, 50).bigBags,
    });
    expect(res.body.movement.smallBagsMoved).toBe(30);
    expect(res.body.movement.bigBagsMoved).toBe(20);
  });

  it('confirms Small & Big with an explicit reconciling split', async () => {
    const { target, source } = await seedPair({ sourceBags: 50, sourceBagType: 'S' });
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Confirm split merge', sourceBagCategory: 'Small & Big',
      repackedSmallBags: 30, repackedBigBags: 20,
    });
    expect(res.status).toBe(200);
    expect(res.body.movement.smallBagsMoved).toBe(30);
    expect(res.body.movement.bigBagsMoved).toBe(20);
  });

  it('confirms Hybrid with quantity and rate, updating the rent obligation according to outward SSOT', async () => {
    const { target, source } = await seedPair();
    const plain = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Baseline merge without category',
    });
    expect(plain.status).toBe(200);

    // Seed Feb 2026 source merging into Mar 2026 target so Feb (1 completed period) accrues Hybrid rent while live Season 2026 continues on target
    const { target: target2, source: source2 } = await seedPair({
      targetBagType: 'Hybrid',
      sourceDate: new Date('2026-02-10'),
      targetDate: new Date('2026-03-10'),
    });
    const hybrid = await postMerge({
      targetGrnId: target2, sourceGrnIds: [source2], movementDate: new Date(),
      remarks: 'Hybrid confirmed merge', sourceBagCategory: 'Hybrid',
      sourceQuantity: 50, sourceBagPrice: 99.99,
    });
    expect(hybrid.status).toBe(200);
    expect(hybrid.body.movement.smallBagsMoved + hybrid.body.movement.bigBagsMoved).toBe(50);
    expect(hybrid.body.movement.sourceBagCategory).toBe('Hybrid');
    expect(hybrid.body.movement.financialSnapshot.rentAmount).toBe(2000);
    expect(hybrid.body.targetGrn.rentAmount).toBe(2000);
    const closedSource = await GrnModel.findOne({ id: source2 }).lean().exec();
    expect(closedSource?.rentAmount).toBe(1000);
  });

  it('rejects retired Small-only category with guidance toward the split', async () => {
    const { target, source } = await seedPair();
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Retired category rejected', sourceBagCategory: 'Small',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Small & Big split');
  });

  it('treats Mixed as Hybrid-family without reinterpretation', async () => {
    const { target, source } = await seedPair({ targetBagType: 'Hybrid' });
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Mixed confirmed merge', sourceBagCategory: 'Mixed',
      sourceQuantity: 50, sourceSeasonalBagPrice: 10, sourceMonthlyBagPrice: 10,
    });
    expect(res.status).toBe(200);
    expect(res.body.movement.smallBagsMoved + res.body.movement.bigBagsMoved).toBe(50);
    expect(res.body.movement.sourceBagCategory).toBe('Mixed');
  });

  it('rejects Hybrid quantity mismatch, missing rates, and incompatible bag families', async () => {
    const { target, source } = await seedPair();
    const mismatch = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Hybrid quantity mismatch', sourceBagCategory: 'Hybrid',
      sourceQuantity: 20, sourceBagPrice: 10,
    });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error).toContain('must match total moved stock');

    const incompatible = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Hybrid into S/B without repack', sourceBagCategory: 'Hybrid', sourceQuantity: 50,
    });
    expect(incompatible.status).toBe(400);
    expect(incompatible.body.error).toContain('Cannot merge Hybrid and S/B');

    const { target: hybridTarget, source: datedSource } = await seedPair({ targetBagType: 'Hybrid', sourceDate: new Date('2026-02-10'), targetDate: new Date('2026-03-10') });
    const noRate = await postMerge({
      targetGrnId: hybridTarget, sourceGrnIds: [datedSource], movementDate: new Date('2026-06-01'),
      remarks: 'Hybrid missing rate', sourceBagCategory: 'Hybrid', sourceQuantity: 50,
    });
    expect(noRate.status).toBe(400);
    expect(noRate.body.error).toMatch(/per-bag rate|Hybrid rate is required/);
  });

  it('revalidates at execution: post-assessment delivery shrinks the moved total', async () => {
    const { target, source } = await seedPair();
    await deliveryService.createDelivery(facilityId, { grnId: source, smallBags: 20, bigBags: 0 }, 'usr-mov-bagcat');
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Merge after partial delivery',
    });
    expect(res.status).toBe(200);
    expect(res.body.movement.totalBagsMoved).toBe(30);
    expect(res.body.targetGrn.bags).toBe(130);
  });

  it('revalidates at execution: fully delivered source cannot merge', async () => {
    const { target, source } = await seedPair();
    await deliveryService.createDelivery(facilityId, { grnId: source, smallBags: 50, bigBags: 0 }, 'usr-mov-bagcat');
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Merge after full delivery',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('zero remaining bags');
    const persistedTarget = await GrnModel.findOne({ id: target }).lean().exec();
    expect(persistedTarget?.bags).toBe(100);
  });

  it('transfers ownership with Hybrid confirmation and applies authoritative rates', async () => {
    const { source } = await seedPair({ sourceBags: 40, sourceBagType: 'Hybrid', sourceDate: new Date('2025-07-01') });
    await GrnModel.updateOne({ id: source }, { $set: { bagPrice: 110, hamaliRate: 0 } });
    await CommodityRateModel.updateMany({ commodityId }, { $set: { hamaliSnapshot: 0 } });
    for (const start of ['2026-01-01', '2026-02-01', '2026-03-01']) {
      await request(app).post(`/api/facilities/${facilityId}/grns/${source}/hybrid-renewals`)
        .set('Authorization', `Bearer ${adminToken}`).send({ start, rate: start === '2026-03-01' ? 120 : 40 }).expect(200);
    }
    const customerB = await seedCustomer({ id: 'cust-bc-b', facilityId, name: 'Trader Buyer' });
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/transfer-ownership`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: source, newCustomerId: customerB, movementDate: new Date(),
        remarks: 'Transfer ownership with Hybrid rates', sourceBagCategory: 'Hybrid', sourceQuantity: 40,
        sourceSeasonalBagPrice: 250, sourceMonthlyBagPrice: 40, paymentDecision: 'AGREED_PENDING',
      });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.grn).toMatchObject({ rentAmount: 1000, activeNetRent: 4800 });
    const updated = await GrnModel.findOne({ id: source }).lean().exec();
    expect(updated?.rentAmount).toBe(1000);
    expect(updated?.customerId).toBe(customerB);
    expect(updated?.bagPrice).toBe(110);
  });

  it('merges an unverified lot with confirmed S/B counts without physical repack', async () => {
    const { target, source } = await seedPair({ sourceBags: 40, sourceBagType: 'S+B' });
    const res = await postMerge({
      targetGrnId: target, sourceGrnIds: [source], movementDate: new Date(),
      remarks: 'Confirmed S/B without physical repack',
      sourceBagCategory: 'S/B', repackedSmallBags: 25, repackedBigBags: 15,
      isRepackSelected: false,
    });
    expect(res.status).toBe(200);
    expect(res.body.movement.smallBagsMoved).toBe(25);
    expect(res.body.movement.bigBagsMoved).toBe(15);
    expect(res.body.targetGrn).toMatchObject({ bags: 140, smallBags: 125, bigBags: 15 });
  });
});
