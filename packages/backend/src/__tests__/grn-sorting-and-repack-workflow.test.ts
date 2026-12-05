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
      rentType: 'Seasonal', rentAmount, grnNumber,
    });

  it('rejects repacking if GRN has not completed sorting confirmation', async () => {
    const grnId = await createTestGrn('GRN-26-27-0101');
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, resultingBagType: 'S/B', destinationChamber: 'CH-09', repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Attempt repacking before sorting' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('PRECONDITION_FAILED');
  });

  it('sorting fails if confirmed details do not match existing GRN', async () => {
    const grnId = await createTestGrn('GRN-26-27-0102');

    // Mismatched bags count
    const resCount = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmedBagType: 'S/B', confirmedBags: 80 });
    expect(resCount.status).toBe(400);
    expect(resCount.body.error).toContain('CONFIRMATION_MISMATCH');

    // Mismatched bag type on a verified S/B lot: confirming Hybrid is rejected
    const verifiedGrnId = await seedGrn({
      facilityId, customerId, customerName: 'Farmer Gopal', commodityId,
      commodityName: 'Potato', chamber: 'CH-01', bags: 100, bagType: 'S/B',
      smallBags: 60, bigBags: 40, rentType: 'Seasonal', rentAmount: 5000, grnNumber: 'GRN-26-27-0102V',
    });
    const resType = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId: verifiedGrnId, confirmedBagType: 'Hybrid', confirmedBags: 100 });
    expect(resType.status).toBe(400);
    expect(resType.body.error).toContain('CONFIRMATION_MISMATCH');

    // Obsolete non-operational bag type rejected by contract schema
    const resObsolete = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmedBagType: 'S', confirmedBags: 100 });
    expect(resObsolete.status).toBe(400);
    expect(resObsolete.body.error).toContain('Validation failed');
  });

  it('sorting generates rent bill, verifies lot, and preserves bag composition', async () => {
    const grnId = await createTestGrn('GRN-26-27-0103');
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmedBagType: 'S/B', confirmedBags: 100, totalBagsWeight: 5000 });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.isSortingComplete).toBe(true);
    // Active season lot: active subscription excluded from Step 1, no fabricated receipts
    expect(res.body.billedAmount).toBe(0);
    expect(res.body.receiptNumber).toBeUndefined();

    const updated = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(updated?.isSorted).toBe(true);
    expect(updated?.totalBagsWeight).toBe(5000);
    // Composition and bags remain untouched
    expect(updated?.bags).toBe(100);
    expect(updated?.bagType).toBe('S/B');
  });

  it('completes full workflow: sorting confirms, repacking edits composition, issues del-rpk- bill, and recalculates prospective rent', async () => {
    const grnId = await createTestGrn('GRN-26-27-0104', 3000);

    // Step 1: Sorting confirms lot (active season debt excluded from Step 1)
    const sortRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId,
        confirmedBagType: 'S/B',
        confirmedBags: 100,
        confirmedSmallBags: 60,
        confirmedBigBags: 40,
        totalBagsWeight: 5200,
      });

    expect(sortRes.status).toBe(200);
    expect(sortRes.body.success).toBe(true);
    expect(sortRes.body.billedAmount).toBe(0);
    expect(sortRes.body.receiptNumber).toBeUndefined();

    // Step 2: Validation blocks 0-bag repack even when isCustomerAgreed is false
    const failZeroRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId,
        isCustomerAgreed: false,
        resultingBagType: 'S/B',
        destinationChamber: 'CH-09',
        repackedSmallBags: 0,
        repackedBigBags: 0,
        remarks: 'Should reject zero bags even without hamali',
      });
    expect(failZeroRes.status).toBe(400);

    // Step 2: Repacking into S/B (60 small + 40 big = 100 bags) issues actionable del-rpk- bill
    const repackRes = await request(app).post(`/api/facilities/${facilityId}/internal-movements/repack`).set('Authorization', `Bearer ${adminToken}`).send({
      grnId, resultingBagType: 'S/B', destinationChamber: 'CH-09', repackedSmallBags: 60, repackedBigBags: 40,
      referenceWeight: 5000, remarks: 'Sorted and repacked for cold room storage',
    });

    expect(repackRes.status, JSON.stringify(repackRes.body)).toBe(200);
    expect(repackRes.body.success).toBe(true);
    expect(repackRes.body.repackVariance).toBe(0);
    // Hamali: 100 repacked bags * 4 = 400 + actionable del-rpk- challan
    expect(repackRes.body.hamaliCharge).toBe(400);
    expect(repackRes.body.repackDeliveryId).toMatch(/^del-rpk-/);
    expect(repackRes.body.repackChallanNumber).toBeDefined();

    const rpkChallan = await DeliveryChallanModel.findOne({ id: repackRes.body.repackDeliveryId }).lean().exec();
    expect(rpkChallan?.rentCharge).toBe(400);
    const rentSummary = await rentService.getRentSummary(facilityId, grnId);
    expect(rentSummary.deliveryBills?.some((b) => b.deliveryId.startsWith('del-rpk-') && b.rentCharge === 400 && b.rentPaymentStatus === 'Not Settled')).toBe(true);

    // Verify GRN document state: prospective net rent recalculated after Immediate del-rpk- (100 * (30 - 4) = 2600)
    const grn = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(grn?.chamber).toBe('CH-09');
    expect(grn?.bagType).toBe('S/B');
    expect(grn?.bags).toBe(100);
    expect(grn?.smallBags).toBe(60);
    expect(grn?.bigBags).toBe(40);
    expect(grn?.totalBagsWeight).toBe(5000);
    expect(grn?.rentAmount).toBe(2600);

    // Verify Internal Movement history record
    const movement = await InternalMovementModel.findOne({ targetGrnId: grnId, movementType: 'REPACK' }).lean().exec();
    expect(movement).toBeDefined();
    expect(movement?.movementType).toBe('REPACK');
    expect(movement?.repackVariance).toBe(0);
    expect(movement?.hamaliCharge).toBe(400);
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

  it('supports editable repacked variance and S/B -> Hybrid conversion with del-rpk- billing', async () => {
    const grnId = await createTestGrn('GRN-26-27-0105', 3000);
    await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/sort`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 });

    const repackRes = await request(app).post(`/api/facilities/${facilityId}/internal-movements/repack`).set('Authorization', `Bearer ${adminToken}`).send({
      grnId, resultingBagType: 'Hybrid', destinationChamber: 'CH-05', repackedQuantity: 90,
      repackSeasonalBagPrice: 35, repackMonthlyBagPrice: 6, remarks: 'Sorted damaged bags and rebagged into 90 Hybrid bags',
    });

    expect(repackRes.status, JSON.stringify(repackRes.body)).toBe(200);
    expect(repackRes.body.repackVariance).toBe(-10);
    expect(repackRes.body.hamaliCharge).toBe(360);
    expect(repackRes.body.repackDeliveryId).toMatch(/^del-rpk-/);

    const updated = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(updated?.bagType).toBe('Hybrid');
    expect(updated?.bags).toBe(90);
    expect(updated?.smallBags).toBe(0);
    expect(updated?.bigBags).toBe(0);
    expect(updated?.smallBagPrice).toBe(35);
    expect(updated?.bigBagPrice).toBe(6);
  });
});
