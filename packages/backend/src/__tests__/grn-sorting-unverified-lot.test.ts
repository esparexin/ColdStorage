import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { GrnModel } from '../database/models/grn.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { seedControllerRates } from './helpers/lifecycle-testkit.js';
import { getGrnMovementHistory } from '../modules/common/grn-movement-history.js';
import { readLedgerBalance } from '../modules/inventory/ledger-balance.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
  resetStockCollections,
} from './helpers/stock-reset.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';
import { seedCustomer, seedFacility, seedGrn } from './helpers/master-data-fixtures.js';

const app = createApp();
const seedAuth = createAuthSeeder(config.jwtSecret);
const facilityId = 'fac-sorting-unverified';

describe('GRN Sorting - Unverified Lot Manual Confirmation', () => {
  let adminToken: string;
  let customerId: string;
  let commodityId: string;

  beforeAll(async () => {
    await connectToTestDatabase();
    ({ token: adminToken } = await seedAuth({
      userId: 'usr-sort-unverified',
      username: 'sort.unverified',
      role: 'ADMIN',
      facilityIds: [facilityId],
    }));
  });

  afterAll(disconnectTestDatabase);

  beforeEach(async () => {
    await resetStockCollections();
    await CommodityRateModel.deleteMany({});
    await mongoose.connection.collection('rentpayments').deleteMany({});
    await mongoose.connection.collection('deliverychallans').deleteMany({});
    await mongoose.connection.collection('internalmovements').deleteMany({});
    await seedFacility({ id: facilityId, code: 'SVF', name: 'Sorting Unverified Facility' });
    customerId = await seedCustomer({ id: 'cust-svf-1', facilityId, name: 'Farmer Ravi' });
    const cmd = await CommodityModel.create({
      id: 'cmd-svf-potato',
      name: 'Potato',
      normalizedName: 'potato',
      isActive: true,
      isHamaliApplicable: true,
      hamaliRate: 4,
    });
    commodityId = cmd.id;
    await CommodityRateModel.create({
      id: 'crt-svf', commodityId, rentType: 'Seasonal', effectiveFrom: new Date('2025-01-01'), smallRate: 50, bigRate: 50, isActive: true,
    });
  });

  const createUnverifiedGrn = async (grnNumber: string) => {
    const grnId = await seedGrn({
      facilityId,
      customerId,
      customerName: 'Farmer Ravi',
      commodityId,
      commodityName: 'Potato',
      chamber: 'CH-01',
      bags: 100,
      bagType: 'S/B',
      rentType: 'Seasonal',
      rentAmount: 5000,
      grnNumber,
    });
    // Explicitly unverified inward lot
    await GrnModel.updateOne({ id: grnId }, { $set: { isCompositionVerified: false } });
    return grnId;
  };

  it('rejects confirmation when small and big bags sum does not match total', async () => {
    const grnId = await createUnverifiedGrn('GRN-26-27-0201');

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 30 }, resultingBagType: 'S/B', repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Final repack' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Validation failed');
  });

  it('verifies an explicit split when the repacking form is submitted', async () => {
    const grnId = await createUnverifiedGrn('GRN-26-27-0202');

    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 65, confirmedBigBags: 35 }, resultingBagType: 'S/B', repackedSmallBags: 65, repackedBigBags: 35, remarks: 'Final repack' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.repackVariance).toBe(0);

    const updated = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(updated?.bagType).toBe('S/B');
    expect(updated?.smallBags).toBe(65);
    expect(updated?.bigBags).toBe(35);
    expect(updated?.isCompositionVerified).toBe(true);
    expect(updated?.isSorted).toBe(false);

    // Ledger split matches confirmed 65S / 35B and does not inflate netDeliveredBags
    const bal = await readLedgerBalance(facilityId, grnId);
    expect(bal.total).toBe(100);
    expect(bal.smallBags).toBe(65);
    expect(bal.bigBags).toBe(35);
    const history = await getGrnMovementHistory(facilityId, grnId);
    expect(history?.netDeliveredBags).toBe(0);
  });

  it('allows unverified S/B lot to confirm as Hybrid with rates without crashing GrnModel validation', async () => {
    const grnId = await createUnverifiedGrn('GRN-26-27-0202H');
    const res = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId, confirmation: { grnId, confirmedBagType: 'Hybrid', confirmedBags: 100, seasonalBagPrice: 48, monthlyBagPrice: 8 },
        resultingBagType: 'Hybrid', repackSeasonalBagPrice: 48, repackMonthlyBagPrice: 8, repackedQuantity: 100, remarks: 'Hybrid final' });

    expect(res.status).toBe(200);
    const updated = await GrnModel.findOne({ id: grnId }).lean().exec();
    expect(updated?.bagType).toBe('Hybrid');
    expect(updated?.smallBags).toBe(0);
    expect(updated?.bigBags).toBe(0);
    expect(updated?.smallBagPrice).toBe(48);
    expect(updated?.bigBagPrice).toBe(8);
    expect(updated?.isCompositionVerified).toBe(true);
    expect(updated?.isSorted).toBe(false);
  });

  it('completes repacking with isCustomerAgreed: false yielding ₹0 hamali charge and clean reference bill', async () => {
    const grnId = await createUnverifiedGrn('GRN-26-27-0203');
    const repackRes = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
      confirmation: { grnId, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 },
        grnId,
        isCustomerAgreed: false,
        resultingBagType: 'S/B',
        destinationChamber: 'CH-03',
        repackedSmallBags: 60,
        repackedBigBags: 40,
        remarks: 'Customer declined repacking labor / own labor',
      });

    expect(repackRes.status).toBe(200);
    expect(repackRes.body.success).toBe(true);
    expect(repackRes.body.hamaliCharge).toBe(0);
    expect(repackRes.body.totalServiceCharge).toBe(0);
    expect(repackRes.body.sortingInvoiceNumber).toBeDefined();

    const movement = await InternalMovementModel.findOne({ targetGrnId: grnId, movementType: 'REPACK' }).lean().exec();
    expect(movement?.hamaliCharge).toBe(0);
    expect(movement?.sortingLaborCharge).toBe(0);
    expect(await DeliveryChallanModel.countDocuments({ grnId, id: /^del-rpk-(?!old-)/ })).toBe(0);
  });

  it('rejects Hybrid confirmation/repack without rates, rejects S/B commodity prices as Hybrid rates, and enforces centralized Hamali rate (#332)', async () => {
    const grn1 = await createUnverifiedGrn('GRN-26-27-0204R');
    const missingSort = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId: grn1, confirmation: { grnId: grn1, confirmedBagType: 'Hybrid', confirmedBags: 100 }, resultingBagType: 'Hybrid', repackedQuantity: 100, remarks: 'Hybrid final' });
    expect(missingSort.status).toBe(400);

    await seedControllerRates(commodityId, { small: 125, big: 205 }, { small: 30, big: 40 });
    await GrnModel.updateOne({ id: grn1 }, { $set: { smallBagPrice: 125, bigBagPrice: 205 } }).exec();
    const resolvedSort = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ grnId: grn1, confirmation: { grnId: grn1, confirmedBagType: 'Hybrid', confirmedBags: 100 }, resultingBagType: 'Hybrid', repackedQuantity: 100, remarks: 'Hybrid final' });
    expect(resolvedSort.status).toBe(400);
    expect(await GrnModel.findOne({ id: grn1 }).lean()).toMatchObject({ bagType: 'S/B', smallBagPrice: 125, bigBagPrice: 205 });
    expect(await DeliveryChallanModel.countDocuments({ grnId: grn1 })).toBe(0);
    expect((await readLedgerBalance(facilityId, grn1)).total).toBe(100);

    const grn2 = await createUnverifiedGrn('GRN-26-27-0205H');
    // Client zero sortingLaborRatePerBag is ignored when isHamaliApplicable=true & hamaliRate=4
    const repackGen = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
      confirmation: { grnId: grn2, confirmedBagType: 'S/B', confirmedBags: 100, confirmedSmallBags: 60, confirmedBigBags: 40 },
        grnId: grn2, resultingBagType: 'S/B', destinationChamber: 'CH-04',
        repackedSmallBags: 60, repackedBigBags: 40, hamaliGenerationMode: 'GENERATE',
        sortingLaborRatePerBag: 0, totalSortingLaborCharge: 0, remarks: 'Verify centralized rate override rejection',
      });
    expect(repackGen.status).toBe(200);
    expect(repackGen.body.hamaliCharge).toBe(0);
    expect(repackGen.body.grn.activeHamaliRate).toBe(4);

    // Unconfigured Hamali rate on applicable commodity fails closed with 400
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 0 } }).exec();
    await GrnModel.updateOne({ id: grn2 }, { $set: { hamaliRate: null, isSorted: true } }).exec();
    const missingHamali = await request(app)
      .post(`/api/facilities/${facilityId}/internal-movements/repack`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        grnId: grn2, resultingBagType: 'S/B', destinationChamber: 'CH-04',
        repackedSmallBags: 60, repackedBigBags: 40, remarks: 'Should reject missing commodity Hamali',
      });
    expect(missingHamali.status).toBe(400);
  });
});
