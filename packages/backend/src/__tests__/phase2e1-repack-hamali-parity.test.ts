import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { createDeliveryWithRetry } from '../modules/delivery/handlers/create-delivery.handler.js';
import { createGrn } from '../modules/grn/handlers/create-grn.handler.js';
import { internalMovementService } from '../modules/internal-movement/internal-movement.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { resetAllFinancialCollections, seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Phase 2E.1 — Repacking Duplicate Rent & Hamali Parity', { timeout: 35000 }, () => {
  const facilityId = 'fac-p2e1';
  const customerId = 'cust-p2e1';
  const userId = 'usr-p2e1';
  const commodityId = 'cmd-p2e1-mirchi';
  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let seq = 5000;

  beforeAll(async () => {
    process.env.ALLOW_HISTORICAL_TESTING_DATES = 'true';
    await connectToTestDatabase();
  });

  afterAll(async () => {
    if (originalEnv !== undefined) process.env.ALLOW_HISTORICAL_TESTING_DATES = originalEnv;
    else delete process.env.ALLOW_HISTORICAL_TESTING_DATES;
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await resetAllFinancialCollections();
    await seedOrganizationSettings();
    await FacilityModel.create({ id: facilityId, name: 'Phase 2E1 Facility', code: 'P2E1', isActive: true });
    await CustomerModel.create({ id: customerId, name: 'Test Farmer', facilityIds: [facilityId], isActive: true });
    await CommodityModel.create({ id: commodityId, name: 'Mirchi', normalizedName: 'mirchi', isActive: true, isHamaliApplicable: true, hamaliRate: 20 });
    await seedControllerRates(commodityId, { small: 100, big: 150 }, { small: 20, big: 30 });
  });

  it('matches GRN 0005 (6S/4B -> 5S/5B) exact ₹1,450 total obligation across Immediate (GENERATE) and Deferred (DEFER) with partial & full outward', async () => {
    const run0005 = async (mode: 'GENERATE' | 'DEFER', grnNo: string) => {
      await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 20 } });
      const { grn } = await createGrn(facilityId, {
        grnNumber: grnNo, date: new Date('2026-04-01'), customerId, commodityId,
        chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 6, bigBags: 4, rentType: 'Seasonal',
        rentAmount: 1200, smallBagPrice: 100, bigBagPrice: 150,
      }, userId);
      await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 25 } });
      await internalMovementService.sortGrn(facilityId, {
        grnId: grn.id, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 6, confirmedBigBags: 4,
        paymentMode: 'Cash', paymentDecision: 'SETTLE_NOW',
      }, userId);
      const rpk = await internalMovementService.repackGrn(facilityId, {
        grnId: grn.id, resultingBagType: 'S/B', destinationChamber: 'CH-02', repackedSmallBags: 5, repackedBigBags: 5,
        isCustomerAgreed: mode === 'GENERATE', hamaliGenerationMode: mode, sortingLaborRatePerBag: mode === 'GENERATE' ? 25 : 0,
        remarks: `GRN 0005 ${mode}`,
      }, userId);
      return { grnId: grn.id, rpk };
    };

    const imm = await run0005('GENERATE', '0005-IMM');
    const immGrn = await GrnModel.findOne({ id: imm.grnId }).lean();
    expect(immGrn?.hamaliRate).toBe(20);
    expect(immGrn?.activeHamaliRate).toBe(25);
    expect(immGrn?.rentAmount).toBe(1000);
    const immOld = await DeliveryChallanModel.findOne({ grnId: imm.grnId, billScope: 'PRIOR_STOCK' }).lean();
    const immNew = await DeliveryChallanModel.findOne({ grnId: imm.grnId, billScope: 'REPACK_NEW_BAGS' }).lean();
    expect(immOld?.rentCharge).toBe(200);
    expect(immNew?.rentCharge).toBe(250);
    expect(immNew?.billedNetRentAmount).toBe(0);
    expect((await rentService.getRentSummary(facilityId, imm.grnId)).totalDue).toBe(1450);

    await createDeliveryWithRetry(facilityId, { grnId: imm.grnId, date: new Date('2026-07-01'), smallBags: 3, bigBags: 2 }, userId);
    const immOut1 = await DeliveryChallanModel.findOne({ grnId: imm.grnId, billScope: 'OUTWARD' }).lean();
    expect(immOut1?.rentCharge).toBe(475);
    expect(immOut1?.billedHamaliAmount).toBe(0);
    await createDeliveryWithRetry(facilityId, { grnId: imm.grnId, date: new Date('2026-07-15'), smallBags: 2, bigBags: 3 }, userId);
    expect((await rentService.getRentSummary(facilityId, imm.grnId)).totalDue).toBe(1450);

    const def = await run0005('DEFER', '0005-DEF');
    const defGrn = await GrnModel.findOne({ id: def.grnId }).lean();
    expect(defGrn?.hamaliRate).toBe(20);
    expect(defGrn?.activeHamaliRate).toBe(25);
    expect(defGrn?.rentAmount).toBe(1250);
    expect(await DeliveryChallanModel.findOne({ grnId: def.grnId, billScope: 'REPACK_NEW_BAGS' })).toBeNull();
    expect(def.rpk.movement.hamaliGenerationMode).toBe('DEFER');
    expect((await rentService.getRentSummary(facilityId, def.grnId)).totalDue).toBe(1450);

    await createDeliveryWithRetry(facilityId, { grnId: def.grnId, date: new Date('2026-07-01'), smallBags: 3, bigBags: 2 }, userId);
    const defOut1 = await DeliveryChallanModel.findOne({ grnId: def.grnId, billScope: 'OUTWARD' }).lean();
    expect(defOut1?.rentCharge).toBe(600);
    expect(defOut1?.billedHamaliAmount).toBe(125);
    expect(defOut1?.billedNetRentAmount).toBe(475);
    await createDeliveryWithRetry(facilityId, { grnId: def.grnId, date: new Date('2026-07-15'), smallBags: 2, bigBags: 3 }, userId);
    expect((await rentService.getRentSummary(facilityId, def.grnId)).totalDue).toBe(1450);
  });

  it('matches GRN 0002 (₹2,600 Immediate & Deferred parity) + Source GRN 0007 (₹960)', async () => {
    const run0002 = async (mode: 'GENERATE' | 'DEFER', tag: string) => {
      await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 20 } });
      const { grn: target } = await createGrn(facilityId, {
        grnNumber: `0002-${tag}`, date: new Date('2026-04-01'), customerId, commodityId,
        chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentType: 'Seasonal', rentAmount: 1000,
      }, userId);
      const { grn: source } = await createGrn(facilityId, {
        grnNumber: `0007-${tag}`, date: new Date('2026-04-01'), customerId, commodityId,
        chamber: 'CH-02', bags: 8, bagType: 'S/B', smallBags: 8, bigBags: 0, rentType: 'Seasonal', rentAmount: 800,
        smallBagPrice: 100, bigBagPrice: 150,
      }, userId);
      await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 25 } });
      await internalMovementService.mergeGrn(facilityId, {
        targetGrnId: target.id, sourceGrnIds: [source.id], movementDate: new Date('2026-06-15'), additionalRentAmount: 0,
        isRepackSelected: true, repackedSmallBags: 12, repackedBigBags: 8, destinationChamber: 'CH-03',
        hamaliGenerationMode: mode, remarks: `GRN 0002 ${mode}`,
      }, userId);
      return { targetId: target.id, sourceId: source.id };
    };

    const imm = await run0002('GENERATE', 'IMM');
    const immTarget = await rentService.getRentSummary(facilityId, imm.targetId);
    const immSource = await rentService.getRentSummary(facilityId, imm.sourceId);
    expect(immSource.totalDue).toBe(960);
    expect(immTarget.rentAmount).toBe(1900);
    expect(immTarget.totalDue).toBe(2600);

    const def = await run0002('DEFER', 'DEF');
    const defTarget = await rentService.getRentSummary(facilityId, def.targetId);
    expect(defTarget.rentAmount).toBe(2400);
    expect(defTarget.totalDue).toBe(2600);
    expect(await InternalMovementModel.countDocuments({ targetGrnId: def.targetId, hamaliGenerationMode: 'DEFER' })).toBe(1);
  });

  it('preserves Monthly parity (Immediate == Deferred), repeated repacking after partial outward, and unpaid/partially paid bills', async () => {
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 20 } });
    const today = new Date();
    const { grn: mImm } = await createGrn(facilityId, {
      grnNumber: `M-${++seq}`, date: today, customerId, commodityId,
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentType: 'Monthly', rentAmount: 200,
    }, userId);
    const { grn: mDef } = await createGrn(facilityId, {
      grnNumber: `M-${++seq}`, date: today, customerId, commodityId,
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentType: 'Monthly', rentAmount: 200,
    }, userId);
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 25 } });
    for (const g of [mImm, mDef]) {
      await internalMovementService.sortGrn(facilityId, { grnId: g.id, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0, paymentMode: 'Cash', paymentDecision: 'SETTLE_NOW' }, userId);
    }
    await internalMovementService.repackGrn(facilityId, { grnId: mImm.id, resultingBagType: 'S/B', destinationChamber: 'CH-02', repackedSmallBags: 5, repackedBigBags: 5, isCustomerAgreed: true, hamaliGenerationMode: 'GENERATE', sortingLaborRatePerBag: 25, remarks: 'Monthly Imm #1' }, userId);
    await internalMovementService.repackGrn(facilityId, { grnId: mDef.id, resultingBagType: 'S/B', destinationChamber: 'CH-02', repackedSmallBags: 5, repackedBigBags: 5, isCustomerAgreed: false, hamaliGenerationMode: 'DEFER', sortingLaborRatePerBag: 0, remarks: 'Monthly Def #1' }, userId);
    // 0 completed Monthly cycles -> sort bills ₹0; del-rpk-old- bills ₹200 old Hamali; Immediate (del-rpk- 250 + net 0) == Deferred (rentAmount 250) => ₹450
    expect((await rentService.getRentSummary(facilityId, mImm.id)).totalDue).toBe(450);
    expect((await rentService.getRentSummary(facilityId, mDef.id)).totalDue).toBe(450);

    // Partial payment on REPACK_NEW_BAGS + Partial Outward + Repeated Repack #2 on Seasonal Immediate
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 20 } });
    const { grn: rep } = await createGrn(facilityId, {
      grnNumber: `REP-${++seq}`, date: new Date('2026-04-01'), customerId, commodityId,
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentType: 'Seasonal', rentAmount: 1000,
    }, userId);
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 25 } });
    await internalMovementService.sortGrn(facilityId, { grnId: rep.id, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0, paymentMode: 'Cash', paymentDecision: 'SETTLE_NOW' }, userId);
    await internalMovementService.repackGrn(facilityId, { grnId: rep.id, resultingBagType: 'S/B', destinationChamber: 'CH-02', repackedSmallBags: 5, repackedBigBags: 5, isCustomerAgreed: true, hamaliGenerationMode: 'GENERATE', sortingLaborRatePerBag: 25, remarks: 'Repack #1' }, userId);
    const rpkBill1 = await DeliveryChallanModel.findOne({ grnId: rep.id, billScope: 'REPACK_NEW_BAGS' }).lean();
    await rentService.recordPayment(facilityId, { grnId: rep.id, deliveryId: rpkBill1!.id, amountPaid: 100, paymentMode: 'Cash', paymentDate: new Date('2026-06-20') }, userId);
    // Partial outward 4S (4*75 = 300) leaving 1S + 5B (6 bags)
    await createDeliveryWithRetry(facilityId, { grnId: rep.id, date: new Date('2026-07-01'), smallBags: 4, bigBags: 0 }, userId);
    await internalMovementService.sortGrn(facilityId, { grnId: rep.id, confirmedBagType: 'S/B', confirmedBags: 6, confirmedSmallBags: 1, confirmedBigBags: 5, paymentMode: 'Cash', paymentDecision: 'AGREED_PENDING' }, userId);
    await internalMovementService.repackGrn(facilityId, { grnId: rep.id, resultingBagType: 'S/B', destinationChamber: 'CH-03', repackedSmallBags: 2, repackedBigBags: 4, isCustomerAgreed: false, hamaliGenerationMode: 'DEFER', sortingLaborRatePerBag: 0, remarks: 'Repack #2' }, userId);
    const sumAfter = await rentService.getRentSummary(facilityId, rep.id);
    expect(sumAfter.totalPaid).toBe(100);
    // Old Hamali (200) already billed in Repack #1 -> zero duplicate PRIOR_STOCK bill in Repack #2!
    expect(await DeliveryChallanModel.countDocuments({ grnId: rep.id, billScope: 'PRIOR_STOCK' })).toBe(1);
    expect(sumAfter.totalDue).toBe(1550);
    expect(sumAfter.remainingBalance).toBe(1450);
  });

  it('preserves agreed ₹100/₹150 rent on active & repacked lots when commodity rises to ₹120/₹180 and Hamali ₹20->₹25, while Direct Inward takes ₹120/₹180', async () => {
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 20 } });
    await seedControllerRates(commodityId, { small: 100, big: 150 }, { small: 20, big: 30 });
    const { grn: existingActive } = await createGrn(facilityId, {
      grnNumber: `RC-${++seq}`, date: new Date('2026-04-01'), customerId, commodityId,
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentType: 'Seasonal', rentAmount: 1000,
      smallBagPrice: 100, bigBagPrice: 150,
    }, userId);
    const { grn: toRepack } = await createGrn(facilityId, {
      grnNumber: `RC-${++seq}`, date: new Date('2026-04-01'), customerId, commodityId,
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentType: 'Seasonal', rentAmount: 1000,
      smallBagPrice: 100, bigBagPrice: 150,
    }, userId);

    // Commodity rates revised upwards: ₹100/₹150 -> ₹120/₹180 inclusive Rent and ₹20 -> ₹25 Hamali
    await CommodityModel.updateOne({ id: commodityId }, { $set: { hamaliRate: 25 } });
    await seedControllerRates(commodityId, { small: 120, big: 180 }, { small: 25, big: 35 });

    // 1. Existing unrepacked lot keeps agreed ₹100 = ₹80 Rent + ₹20 Hamali
    const existingSnap = await GrnModel.findOne({ id: existingActive.id }).lean();
    expect(existingSnap?.smallBagPrice).toBe(100);
    expect(existingSnap?.hamaliRate).toBe(20);
    await createDeliveryWithRetry(facilityId, { grnId: existingActive.id, date: new Date('2026-07-01'), smallBags: 10, bigBags: 0 }, userId);
    const existingOut = await DeliveryChallanModel.findOne({ grnId: existingActive.id, billScope: 'OUTWARD' }).lean();
    expect(existingOut?.rentCharge).toBe(1000);
    expect(existingOut?.billedHamaliAmount).toBe(200);
    expect(existingOut?.billedNetRentAmount).toBe(800);

    // 2. Repacked during active subscription keeps agreed ₹100/₹150 inclusive rate with current ₹25 Hamali (₹75/S net + ₹25 Hamali = ₹100)
    await internalMovementService.sortGrn(facilityId, { grnId: toRepack.id, confirmedBagType: 'S/B', confirmedBags: 10, confirmedSmallBags: 10, confirmedBigBags: 0, paymentMode: 'Cash', paymentDecision: 'SETTLE_NOW' }, userId);
    await internalMovementService.repackGrn(facilityId, { grnId: toRepack.id, resultingBagType: 'S/B', destinationChamber: 'CH-02', repackedSmallBags: 10, repackedBigBags: 0, isCustomerAgreed: true, hamaliGenerationMode: 'GENERATE', sortingLaborRatePerBag: 25, remarks: 'Repack at 100 & 25' }, userId);
    const repackedDoc = await GrnModel.findOne({ id: toRepack.id }).lean();
    expect(repackedDoc?.smallBagPrice).toBe(100);
    expect(repackedDoc?.activeHamaliRate).toBe(25);
    expect(repackedDoc?.rentAmount).toBe(750); // 10 * (100 - 25)
    expect((await rentService.getRentSummary(facilityId, toRepack.id)).totalDue).toBe(1200); // 200 old + 250 new hamali + 750 net

    // 3. New Direct Inward after revision captures ₹120 = ₹95 Rent + ₹25 Hamali (controller validated)
    const { grn: newDirect } = await createGrn(facilityId, {
      grnNumber: `RC-${++seq}`, date: new Date('2026-07-05'), customerId, commodityId,
      chamber: 'CH-03', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0, rentType: 'Seasonal', rentAmount: 1200,
      smallBagPrice: 120, bigBagPrice: 180,
    }, userId, { requireRates: true });
    expect(newDirect.smallBagPrice).toBe(120);
    expect(newDirect.hamaliRate).toBe(25);
    expect(newDirect.hamaliAmount).toBe(250);
  });
});
