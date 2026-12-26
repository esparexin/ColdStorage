import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { grnService } from '../modules/grn/grn.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-sorting-repack';

describe('GRN Sorting and Repacking Workflow (Phase 1)', () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-sort-admin',
      username: 'sort.admin',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('deliverychallans').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'SRT', name: 'Sorting Facility' });
    customerId = await seedCustomer({ id: 'cust-srt-1', facilityId, name: 'Farmer Gopal' });
    const cmd = await CommodityModel.create({
      id: 'cmd-potato', name: 'Potato', normalizedName: 'potato', isActive: true, isHamaliApplicable: true, hamaliRate: 4,
    });
    commodityId = cmd.id;
  });

  const createTestGrn = (grnNumber: string, rentAmount = 5000) =>
    seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Potato', chamber: 'CH-01', bags: 100, bagType: 'S/B',
      rentType: 'Seasonal', rentAmount, grnNumber, smallBagPrice: 30, bigBagPrice: 30,
    });

  it('rejects repacking if GRN has not completed sorting confirmation', async () => {
    const grnId = await createTestGrn('GRN-26-27-0101');
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, resultingBagType: 'S/B', destinationChamber: 'CH-09', repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Attempt repacking before sorting' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Sorting confirmation required');
  });

  it('finishes a previously confirmed GRN once through the combined endpoint', async () => {
    const grnId = await createTestGrn('GRN-26-27-0110');
    const sortedAt = new Date();
    await GrnModel.updateOne({ id: grnId }, { $set: { isSorted: true, sortedAt } });
    const submit = () => request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 35,
        remarks: 'Complete previously confirmed stock', idempotencyKey: 'legacy-repack-0110' });
    await submit().expect(200);
    await submit().expect(200);
    expect(await GrnModel.findOne({ id: grnId }).lean()).toMatchObject({ isSorted: false, sortedAt, bags: 95 });
    expect(await InternalMovementModel.countDocuments({ facilityId, movementType: 'REPACK' })).toBe(1);
    expect(await DeliveryChallanModel.countDocuments({ grnId })).toBe(0);
  });

  it('sorting fails if confirmed details do not match existing GRN', async () => {
    const grnId = await createTestGrn('GRN-26-27-0102');

    // Mismatched bags count
    const resCount = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 80 }, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Final repack' });
    expect(resCount.status).toBe(400);
    expect(resCount.body.error).toContain('CONFIRMATION_MISMATCH');

    // Mismatched bag type on a verified S/B lot: confirming Hybrid is rejected
    const verifiedGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Potato', chamber: 'CH-01', bags: 100, bagType: 'S/B',
      smallBags: 60, bigBags: 40, rentType: 'Seasonal', rentAmount: 5000, grnNumber: 'GRN-26-27-0102V',
    });
    const resType = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId: verifiedGrnId, confirmation: { grnId: verifiedGrnId, confirmedBagType: 'Hybrid', confirmedBags: 100 }, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Final repack' });
    expect(resType.status).toBe(400);
    expect(resType.body.error).toContain('CONFIRMATION_MISMATCH');

    // Obsolete non-operational bag type rejected by contract schema
    const resObsolete = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmation: { grnId, confirmedBagType: 'S', confirmedBags: 100 }, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Final repack' });
    expect(resObsolete.status).toBe(400);
    expect(resObsolete.body.error).toContain('Validation failed');
  });

  it('verifies the split and weight in the final submit', async () => {
    const grnId = await createTestGrn('GRN-26-27-0103');
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 }, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 40, referenceWeight: 5000, remarks: 'Final repack' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.repackDeliveryId).toBeUndefined();
    expect(res.body.hamaliCharge).toBe(0);

    const updated = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(updated?.isSorted).toBe(false);
    expect(updated?.isCompositionVerified).toBe(true);
    expect(updated?.totalBagsWeight).toBe(5000);
    // Composition and bags remain untouched
    expect(updated?.bags).toBe(100);
    expect(updated?.bagType).toBe('S/B');
  });

  it('posts both ledger entries and keeps active rent off the bill', async () => {
    const grnId = await createTestGrn('GRN-26-27-0104', 3000);

    const confirmation = { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 };
    const failZeroRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
      grnId, confirmation,
        isCustomerAgreed: false,
        resultingBagType: 'S/B',
        destinationChamber: 'CH-09',
        repackedSmallBags: 0,
        repackedBigBags: 0,
        remarks: 'Should reject zero bags even without hamali',
      });
    expect(failZeroRes.status).toBe(400);

    const repackRes = await request(app).post(`/api/facilities/${facilityId}/internal-movements/repack`).set('Authorization', `Bearer ${adminToken}`).send({
      confirmation,
      grnId, resultingBagType: 'S/B', destinationChamber: 'CH-09', repackedSmallBags: 60, repackedBigBags: 40,
      referenceWeight: 5000, remarks: 'Sorted and repacked for cold room storage',
    });

    expect(repackRes.status, JSON.stringify(repackRes.body)).toBe(200);
    expect(repackRes.body.success).toBe(true);
    expect(repackRes.body.repackVariance).toBe(0);
    expect(repackRes.body.hamaliCharge).toBe(0);
    expect(repackRes.body.repackDeliveryId).toBeUndefined();
    expect(repackRes.body.repackChallanNumber).toBeUndefined();
    expect(await DeliveryChallanModel.countDocuments({ grnId })).toBe(0);
    const rentSummary = await rentService.getRentSummary(facilityId, grnId);
    expect(rentSummary.totalDue).toBe(3400); // Stored base and original legacy share.
    const grn = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(grn?.chamber).toBe('CH-09');
    expect(grn?.bagType).toBe('S/B');
    expect(grn?.bags).toBe(100);
    expect(grn?.smallBags).toBe(60);
    expect(grn?.bigBags).toBe(40);
    expect(grn?.totalBagsWeight).toBe(5000);
    expect(grn?.rentAmount).toBe(3000);
    expect(grn?.activeNetRent).toBeNull();
    expect((await grnService.getGrnById(grnId))?.activeNetRent).toBe(2600);

    // Verify Internal Movement history record
    const movement = await InternalMovementModel.findOne({ targetGrnId: grnId, movementType: 'REPACK' }).lean().exec();
    expect(movement).toBeDefined();
    expect(movement?.movementType).toBe('REPACK');
    expect(movement?.repackVariance).toBe(0);
    expect(movement?.hamaliCharge).toBe(0);
    expect(movement?.repackSourceBags).toBe(100);

    // Verify inventory transactions (outward old, inward new)
    const txs = await InventoryTransactionModel.find({ grnId }).lean().exec();
    const outTx = txs.find((t) => t.transactionType === 'OUTWARD_DELIVERY');
    const inTx = txs.find((t) => t.transactionType === 'INWARD_PUTAWAY' && t.referenceId === movement?.id);
    expect(outTx).toBeDefined();
    expect(inTx).toBeDefined();
    expect(inTx?.chamber).toBe('CH-09');
    expect((outTx?.smallQuantity ?? 0) + (outTx?.bigQuantity ?? 0)).toBe(100);
    expect((inTx?.smallQuantity ?? 0) + (inTx?.bigQuantity ?? 0)).toBe(100);
    expect(inTx?.bagType).toBe('S/B');

    // Verify entity closing bags and net delivered are truthful and not polluted
    const entity = await grnService.getGrnById(grnId);
    expect(entity?.bags).toBe(100);
    expect(entity?.closingBags).toBe(100);
    expect(entity?.netDeliveredBags).toBe(0);
  });

  it('supports editable repacked variance and S/B -> Hybrid conversion without an immediate bill', async () => {
    const grnId = await createTestGrn('GRN-26-27-0105', 3000);
    const repackRes = await request(app).post(`/api/facilities/${facilityId}/internal-movements/repack`).set('Authorization', `Bearer ${adminToken}`).send({
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 },
      grnId, resultingBagType: 'Hybrid', destinationChamber: 'CH-05', repackedQuantity: 90,
      repackSeasonalBagPrice: 35, repackMonthlyBagPrice: 6, remarks: 'Sorted damaged bags and rebagged into 90 Hybrid bags',
    });

    expect(repackRes.status, JSON.stringify(repackRes.body)).toBe(200);
    expect(repackRes.body.repackVariance).toBe(-10);
    expect(repackRes.body.hamaliCharge).toBe(0);
    expect(repackRes.body.repackDeliveryId).toBeUndefined();

    const updated = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(updated?.bagType).toBe('Hybrid');
    expect(updated?.bags).toBe(90);
    expect(updated?.smallBags).toBe(0);
    expect(updated?.bigBags).toBe(0);
    expect(updated?.smallBagPrice).toBe(35);
    expect(updated?.bigBagPrice).toBe(6);
  });
});
