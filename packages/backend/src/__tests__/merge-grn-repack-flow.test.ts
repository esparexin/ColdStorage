import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase, resetStockCollections } from './helpers/stock-reset.js';
import { readLedgerBalance } from '../modules/inventory/ledger-balance.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-repack-merge-flow';

describe('Integration: Internal Merge with Repacking Flow (GRN 23 = 150 bags, GRN 26 = 50 bags)', () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-merge-tester', username: 'merge.tester', role: 'ADMIN', facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'RMF', name: 'Repack Merge Facility' });
    customerId = await seedCustomer({ id: 'cust-rmf-01', facilityId, name: 'Farmer Ramesh' });

    await CommodityRateModel.create([
      { id: 'crt-rmf-s', commodityId: 'cmd-rmf-potato', rentType: 'Seasonal', smallRate: 20, bigRate: 25, isActive: true },
      { id: 'crt-rmf-m', commodityId: 'cmd-rmf-potato', rentType: 'Monthly', smallRate: 5, bigRate: 7, isActive: true },
    ]);

    const cmd = await CommodityModel.create({
      id: 'cmd-rmf-potato', name: 'Cold Storage Potato', normalizedName: 'cold storage potato',
      isActive: true, isHamaliApplicable: true, hamaliRate: 3,
    });
    commodityId = cmd.id;
  });

  async function seedTestGrnPair(opts?: {
    targetRentType?: 'Seasonal' | 'Monthly'; targetRentAmount?: number; targetBagType?: 'S' | 'B' | 'S+B' | 'Hybrid';
    sourceRentType?: 'Seasonal' | 'Monthly'; sourceRentAmount?: number; sourceBagType?: 'S' | 'B' | 'S+B' | 'Hybrid';
    grnSuffix?: string;
  }) {
    const suffix = opts?.grnSuffix ?? '';
    const tBagType = opts?.targetBagType ?? 'S+B';
    const targetGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Ramesh', commodityId, commodityName: 'Cold Storage Potato',
      chamber: 'CH-NORTH-01', bags: 150, bagType: tBagType, smallBags: tBagType === 'Hybrid' ? 150 : 90, bigBags: tBagType === 'Hybrid' ? 0 : 60,
      rentType: opts?.targetRentType ?? 'Seasonal', rentAmount: opts?.targetRentAmount ?? 3000, grnNumber: `GRN-23${suffix}`,
    });
    const sBagType = opts?.sourceBagType ?? 'S+B';
    const sourceGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Ramesh', commodityId, commodityName: 'Cold Storage Potato',
      chamber: 'CH-NORTH-02', bags: 50, bagType: sBagType, smallBags: sBagType === 'Hybrid' ? 50 : 25, bigBags: sBagType === 'Hybrid' ? 0 : 25,
      rentType: opts?.sourceRentType ?? 'Seasonal', rentAmount: opts?.sourceRentAmount ?? 1000, grnNumber: `GRN-26${suffix}`,
    });
    return { targetGrnId, sourceGrnId };
  }

  it('1. Merges GRN 26 (50 bags) into GRN 23 (150 bags) with S/B Repacking & composition confirmation', async () => {
    const { targetGrnId, sourceGrnId } = await seedTestGrnPair();
    const initialTargetBal = await readLedgerBalance(facilityId, targetGrnId);
    expect(initialTargetBal.total).toBe(150);

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [sourceGrnId], movementDate: new Date(),
        isRepackSelected: true, repackedSmallBags: 35, repackedBigBags: 15,
        remarks: 'Repacked 50 bags of GRN 26 into 35S + 15B and merged into GRN 23',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const updatedTarget = await GrnModel.findOne({ id: targetGrnId }).lean();
    expect(updatedTarget?.bags).toBe(50);
    expect(updatedTarget?.smallBags).toBe(35);
    expect(updatedTarget?.bigBags).toBe(15);
    expect(updatedTarget?.isCompositionVerified).toBe(true);
    // Old 150-bag stock unbilled Hamali settled via del-rpk-old-, while Target updates to 50 repacked bags net of Immediate Hamali (35*(20-3) + 15*(25-3) = 925)
    expect(updatedTarget?.rentAmount).toBe(925);

    const updatedSource = await GrnModel.findOne({ id: sourceGrnId }).lean();
    expect(updatedSource?.status).toBe('CLOSED');

    const finalTargetBal = await readLedgerBalance(facilityId, targetGrnId);
    expect(finalTargetBal.total).toBe(50);
    const finalSourceBal = await readLedgerBalance(facilityId, sourceGrnId);
    expect(finalSourceBal.total).toBe(0);

    const movement = await InternalMovementModel.findOne({ targetGrnId }).lean();
    expect(movement?.movementType).toBe('MERGE');
    expect(movement?.totalBagsMoved).toBe(50);
    expect(movement?.hamaliCharge).toBe(150);
  });

  it('2. Merges GRN 26 (50 bags) into GRN 23 (150 bags) with Hybrid Confirmation and blocks S+B + Hybrid without repack', async () => {
    const { targetGrnId: sbTargetId, sourceGrnId: sbSourceId } = await seedTestGrnPair();
    const mixedErr = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId: sbTargetId, sourceGrnIds: [sbSourceId], movementDate: new Date(),
        sourceBagCategory: 'Hybrid', sourceQuantity: 50, sourceBagPrice: 22,
        remarks: 'Mixed S+B and Hybrid without repack rejected',
      });
    expect(mixedErr.status).toBe(400);
    expect(mixedErr.body.error).toContain('Cannot merge Hybrid and S/B lots without repacking');

    const { targetGrnId, sourceGrnId } = await seedTestGrnPair({ targetBagType: 'Hybrid', sourceBagType: 'Hybrid', grnSuffix: '-H' });

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [sourceGrnId], movementDate: new Date(),
        sourceBagCategory: 'Hybrid', sourceQuantity: 50, sourceBagPrice: 22,
        remarks: 'Confirmed 50 bags as Hybrid and merged into GRN 23',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const updatedTarget = await GrnModel.findOne({ id: targetGrnId }).lean();
    expect(updatedTarget?.bags).toBe(200);
    expect(updatedTarget?.isCompositionVerified).toBe(true);

    const finalTargetBal = await readLedgerBalance(facilityId, targetGrnId);
    expect(finalTargetBal.total).toBe(200);
    const finalSourceBal = await readLedgerBalance(facilityId, sourceGrnId);
    expect(finalSourceBal.total).toBe(0);
  });

  it('3. Allows repacking with altered physical bag counts without validation against previous counts', async () => {
    const { targetGrnId, sourceGrnId } = await seedTestGrnPair();

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/merge`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetGrnId, sourceGrnIds: [sourceGrnId], movementDate: new Date(),
        isRepackSelected: true, repackedSmallBags: 20, repackedBigBags: 20,
        remarks: 'Physical repacking resulted in 20S + 20B = 40 bags',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const updatedTarget = await GrnModel.findOne({ id: targetGrnId }).lean();
    expect(updatedTarget?.bags).toBe(40);
    expect(updatedTarget?.smallBags).toBe(20);
    expect(updatedTarget?.bigBags).toBe(20);

    const updatedSource = await GrnModel.findOne({ id: sourceGrnId }).lean();
    expect(updatedSource?.status).toBe('CLOSED');

    const targetBal = await readLedgerBalance(facilityId, targetGrnId);
    expect(targetBal.total).toBe(40);
    const sourceBal = await readLedgerBalance(facilityId, sourceGrnId);
    expect(sourceBal.total).toBe(0);
  });
});
