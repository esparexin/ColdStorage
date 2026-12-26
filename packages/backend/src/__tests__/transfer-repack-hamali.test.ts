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

  it('defers both bag charges on an active subscription through replay', async () => {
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
    expect(rpkChallan).toBeNull();

    const oldBagsChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-rpk-old-/ }).lean();
    expect(oldBagsChallan).toBeNull();

    const trfChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-trf-/ }).lean();
    expect(trfChallan).toBeNull();

    const updatedGrn = await GrnModel.findOne({ id: grn.id }).lean().exec();
    expect(updatedGrn?.hamaliAmount).toBe(0);
    expect(updatedGrn).toMatchObject({ rentAmount: 0, activeNetRent: 1320 });
    expect(updatedGrn?.chamber).toBe('CH-09');

    const summary = await rentService.getRentSummary(facilityId, grn.id);
    expect(summary.totalDue).toBe(0);

    const replay = await internalMovementService.transferOwnership(facilityId, {
      grnId: grn.id, newCustomerId: customerB, movementDate: new Date('2026-06-15'),
      confirmedSmallBags: 6, confirmedBigBags: 4, isRepackSelected: true,
      destinationChamber: 'CH-09', resultingBagType: 'S/B',
      repackedSmallBags: 8, repackedBigBags: 4,
      remarks: 'Transfer with repacking into 12 bags', idempotencyKey: 'trf-idem-repack-1',
    }, userId);
    expect(replay.movement.id).toBe(res.movement.id);
    expect(await DeliveryChallanModel.countDocuments({ grnId: grn.id, id: /^del-rpk-(?!old-)/ })).toBe(0);
    expect(await DeliveryChallanModel.countDocuments({ grnId: grn.id, id: /^del-rpk-old-/ })).toBe(0);
    expect(await InternalMovementModel.countDocuments({ grnId: grn.id })).toBe(1);
  });

  it('uses commodity rates for the new bags without issuing a live-season bill', async () => {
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
    expect(oldBagsChallan).toBeNull();

    const rpkChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-rpk-(?!old-)/ }).lean();
    expect(rpkChallan).toBeNull();

    const updatedGrn = await GrnModel.findOne({ id: grn.id }).lean().exec();
    expect(updatedGrn).toMatchObject({ rentAmount: 0, activeNetRent: 1225 });
    expect(updatedGrn?.hamaliAmount).toBe(0);
    expect(updatedGrn?.smallBagPrice).toBe(110);
    expect(updatedGrn?.bigBagPrice).toBe(185);
  });

  it('bills remaining bags once for past periods and preserves intake after partial delivery', async () => {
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
    expect(extDocs).toHaveLength(0);
    const trfChallan = await DeliveryChallanModel.findOne({ grnId: grn.id, id: /^del-trf-/ }).lean();
    const summary = await rentService.getRentSummary(facilityId, grn.id);
    expect(trfChallan).toMatchObject({ rentCharge: 570, billedHamaliAmount: 0 });
    expect(summary.remainingBalance).toBe(1010);

    const updatedGrn = await GrnModel.findOne({ id: grn.id }).lean().exec();
    expect(updatedGrn?.bags).toBe(10); // Original intake bags preserved!
    expect(updatedGrn?.smallBags).toBe(6);
    expect(updatedGrn?.bigBags).toBe(0);
  });
});
