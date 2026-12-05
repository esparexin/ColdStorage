import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { RentExtensionModel } from '../database/models/rent-extension.model.js';
import { createDeliveryWithRetry } from '../modules/delivery/handlers/create-delivery.handler.js';
import { createGrn } from '../modules/grn/handlers/create-grn.handler.js';
import { internalMovementService } from '../modules/internal-movement/internal-movement.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { resetAllFinancialCollections, seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import {
  connectToTestDatabase,
  disconnectTestDatabase,
} from './helpers/stock-reset.js';

describe('Phase 2B: Transfer of Ownership + del-rpk- Repacking & Bug Fixes', { timeout: 35000 }, () => {
  const facilityId = 'fac-trf-p2b';
  const customerA = 'cust-p2b-a';
  const customerB = 'cust-p2b-b';
  const userId = 'usr-p2b';
  const commodityId = 'cmd-p2b-mirchi';
  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let seq = 4100;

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
    await FacilityModel.create({ id: facilityId, name: 'Phase 2B Facility', code: 'P2B', isActive: true });
    await CustomerModel.create([
      { id: customerA, name: 'Transferor One', facilityIds: [facilityId], isActive: true },
      { id: customerB, name: 'Transferee Two', facilityIds: [facilityId], isActive: true },
    ]);
    await CommodityModel.create({
      id: commodityId, name: 'Mirchi P2B', normalizedName: 'mirchi p2b',
      seasonDuration: 'Seasonal', isHamaliApplicable: true, hamaliRate: 25, isActive: true,
    });
    await seedControllerRates(commodityId, { small: 110, big: 185 }, { small: 30, big: 40 });
  });

  it('issues separate del-rpk- bill on Transfer + Repack without overwriting grn.hamaliAmount', async () => {
    seq += 1;
    const { grn } = await createGrn(facilityId, {
      grnNumber: String(seq), date: new Date('2026-04-10'), customerId: customerA,
      commodityId, chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 6, bigBags: 4,
      rentType: 'Seasonal', rentAmount: 0, smallBagPrice: 110, bigBagPrice: 185,
    }, userId);

    const res = await internalMovementService.transferOwnership(facilityId, {
      grnId: grn.id, newCustomerId: customerB, movementDate: new Date('2026-06-15'),
      confirmedSmallBags: 6, confirmedBigBags: 4, isRepackSelected: true,
      destinationChamber: 'CH-09', resultingBagType: 'S/B',
      repackedSmallBags: 8, repackedBigBags: 4,
      remarks: 'Transfer with repacking into 12 bags', idempotencyKey: 'trf-idem-repack-1',
    }, userId);

    const rpkChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-rpk-(?!old-)/ }).lean();
    expect(rpkChallan).toBeDefined();
    expect(rpkChallan?.rentCharge).toBe(300); // 12 bags * ₹25
    expect(rpkChallan?.customerId).toBe(customerB);

    const oldBagsChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-rpk-old-/ }).lean();
    expect(oldBagsChallan).toBeDefined();
    expect(oldBagsChallan?.rentCharge).toBe(250); // Live-season 10 old bags: ₹0 completed rent + 10*25 inward hamali = 250
    expect(oldBagsChallan?.customerId).toBe(customerB); // Default AGREED_PENDING -> billed to New Customer

    const trfChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-trf-/ }).lean();
    expect(trfChallan).toBeNull(); // Active live-season old bags settled into del-rpk-old- instead of del-trf-

    const updatedGrn = await GrnModel.findOne({ id: grn.id }).lean().exec();
    expect(updatedGrn?.hamaliAmount).toBe(0); // Inward hamali covered by del-rpk-old- (no outward double-billing)
    expect(updatedGrn?.rentAmount).toBe(1320); // New 12 repacked bags net of Immediate Hamali: 8*85 + 4*160 = 1320
    expect(updatedGrn?.chamber).toBe('CH-09');

    const summary = await rentService.getRentSummary(facilityId, grn.id);
    expect(summary.totalDue).toBe(1870); // del-rpk-old- (250) + del-rpk- (300) + new net rentAmount (1320)

    const replay = await internalMovementService.transferOwnership(facilityId, {
      grnId: grn.id, newCustomerId: customerB, movementDate: new Date('2026-06-15'),
      confirmedSmallBags: 6, confirmedBigBags: 4, isRepackSelected: true,
      destinationChamber: 'CH-09', resultingBagType: 'S/B',
      repackedSmallBags: 8, repackedBigBags: 4,
      remarks: 'Transfer with repacking into 12 bags', idempotencyKey: 'trf-idem-repack-1',
    }, userId);
    expect(replay.movement.id).toBe(res.movement.id);
    expect(await DeliveryChallanModel.countDocuments({ grnId: grn.id, id: /^del-rpk-(?!old-)/ })).toBe(1);
    expect(await DeliveryChallanModel.countDocuments({ grnId: grn.id, id: /^del-rpk-old-/ })).toBe(1);
    expect(await InternalMovementModel.countDocuments({ grnId: grn.id })).toBe(1);
  });

  it('assigns del-rpk-old- to Old Customer on SETTLE_NOW and falls back to commodity rates when GRN has ₹0 stored rent', async () => {
    seq += 1;
    const { grn } = await createGrn(facilityId, {
      grnNumber: String(seq), date: new Date('2026-04-10'), customerId: customerA,
      commodityId, chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 6, bigBags: 4,
      rentType: 'Seasonal', rentAmount: 0,
    }, userId);

    await internalMovementService.transferOwnership(facilityId, {
      grnId: grn.id, newCustomerId: customerB, movementDate: new Date('2026-06-15'),
      confirmedSmallBags: 6, confirmedBigBags: 4, isRepackSelected: true,
      destinationChamber: 'CH-09', resultingBagType: 'S/B',
      repackedSmallBags: 5, repackedBigBags: 5,
      paymentDecision: 'SETTLE_NOW',
      remarks: 'Old owner settles prior stock bill at transfer+repack',
    }, userId);

    const oldBagsChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-rpk-old-/ }).lean();
    expect(oldBagsChallan?.customerId).toBe(customerA);
    expect(oldBagsChallan?.rentCharge).toBe(250);

    const rpkChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-rpk-(?!old-)/ }).lean();
    expect(rpkChallan?.customerId).toBe(customerB);
    expect(rpkChallan?.rentCharge).toBe(250);

    const updatedGrn = await GrnModel.findOne({ id: grn.id }).lean().exec();
    expect(updatedGrn?.rentAmount).toBe(1225); // Net: 5*(110-25) + 5*(185-25) = 425 + 800 = 1225
    expect(updatedGrn?.hamaliAmount).toBe(0);
    expect(updatedGrn?.smallBagPrice).toBe(110);
    expect(updatedGrn?.bigBagPrice).toBe(185);
  });

  it('persists RentExtensionModel for completed historical periods, emits full del-trf- without truncation, and preserves intake grn.bags after partial deliveries', async () => {
    seq += 1;
    const { grn } = await createGrn(facilityId, {
      grnNumber: String(seq), date: new Date('2025-05-10'), customerId: customerA,
      commodityId, chamber: 'CH-01', bags: 10, bagType: 'S', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 0, smallBagPrice: 110, bigBagPrice: 185,
    }, userId);

    // Deliver 4 bags outward in first season -> 6 bags remain
    await createDeliveryWithRetry(facilityId, {
      grnId: grn.id, date: new Date('2025-07-01'), smallBags: 4, bigBags: 0,
    }, userId);

    await internalMovementService.transferOwnership(facilityId, {
      grnId: grn.id, newCustomerId: customerB, movementDate: new Date('2026-06-15'),
      confirmedSmallBags: 6, confirmedBigBags: 0, isRepackSelected: false,
      paymentDecision: 'AGREED_PENDING', remarks: 'Transfer remaining 6 bags from 2025 season',
    }, userId);

    const extDocs = await RentExtensionModel.find({ facilityId, grnId: grn.id }).lean();
    expect(extDocs.map((e) => `${e.period}_${e.seasonYear}`).sort()).toEqual(['FEBRUARY_2025', 'JANUARY_2025']);
    const trfChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-trf-/ }).lean();
    const summary = await rentService.getRentSummary(facilityId, grn.id);
    expect(trfChallan).toBeDefined();
    expect(trfChallan?.rentCharge).toBe(summary.remainingBalance);

    const updatedGrn = await GrnModel.findOne({ id: grn.id }).lean().exec();
    expect(updatedGrn?.bags).toBe(10); // Original intake bags preserved!
    expect(updatedGrn?.smallBags).toBe(6);
    expect(updatedGrn?.bigBags).toBe(0);
  });
});
