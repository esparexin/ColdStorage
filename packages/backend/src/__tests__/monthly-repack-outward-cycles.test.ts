import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { createDeliveryWithRetry } from '../modules/delivery/handlers/create-delivery.handler.js';
import { createGrn } from '../modules/grn/handlers/create-grn.handler.js';
import { internalMovementService } from '../modules/internal-movement/internal-movement.service.js';
import { resetAllFinancialCollections, seedControllerRates } from './helpers/lifecycle-testkit.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Monthly Repack → Outward Completed Cycle Exclusion (Q-04A)', { timeout: 35000 }, () => {
  const facilityId = 'fac-mro';
  const customerId = 'cust-mro';
  const userId = 'usr-mro';
  const commodityId = 'cmd-mro';
  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let seq = 7000;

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
    await FacilityModel.create({ id: facilityId, name: 'Monthly Test Facility', code: 'MRO', isActive: true });
    await CustomerModel.create({ id: customerId, name: 'Ramesh Farmer', facilityIds: [facilityId], isActive: true });
    await CommodityModel.create({ id: commodityId, name: 'Chilli', normalizedName: 'chilli', isActive: true, isHamaliApplicable: true, hamaliRate: 10 });
    await seedControllerRates(commodityId, { small: 100, big: 150 }, { small: 30, big: 30 });
  });

  it('excludes completed pre-repack cycles across S/B & Hybrid and preserves Immediate vs Deferred parity', async () => {
    const now = new Date();
    const twoMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 2, Math.min(now.getDate(), 28));
    const setupMonthlyRepacked = async (mode: 'GENERATE' | 'DEFER', resultType: 'S/B' | 'Hybrid', tag: string) => {
      const { grn } = await createGrn(facilityId, {
        grnNumber: `MRO-${tag}-${++seq}`, date: twoMonthsAgo, customerId, commodityId,
        chamber: 'CH-01', bags: 150, bagType: 'S/B', smallBags: 150, bigBags: 0,
        rentType: 'Monthly', rentAmount: 4500, smallBagPrice: 30, bigBagPrice: 30,
      }, userId);
      await internalMovementService.sortGrn(facilityId, {
        grnId: grn.id, confirmedBagType: 'S/B', confirmedBags: 150, confirmedSmallBags: 150, confirmedBigBags: 0,
        paymentMode: 'Cash', paymentDecision: 'AGREED_PENDING',
      }, userId);
      await internalMovementService.repackGrn(facilityId, {
        grnId: grn.id, resultingBagType: resultType, destinationChamber: 'CH-02',
        ...(resultType === 'Hybrid' ? { repackedQuantity: 135, repackMonthlyBagPrice: 30, repackBagPrice: 30 } : { repackedSmallBags: 135, repackedBigBags: 0 }),
        isCustomerAgreed: mode === 'GENERATE', hamaliGenerationMode: mode, sortingLaborRatePerBag: mode === 'GENERATE' ? 10 : 0,
        remarks: `Month 3 repack ${tag}`,
      }, userId);
      return grn.id;
    };

    const hybImm = await setupMonthlyRepacked('GENERATE', 'Hybrid', 'HYB-IMM');
    const hybDef = await setupMonthlyRepacked('DEFER', 'Hybrid', 'HYB-DEF');
    const sbImm = await setupMonthlyRepacked('GENERATE', 'S/B', 'SB-IMM');

    await createDeliveryWithRetry(facilityId, {
      grnId: hybImm, date: now, bagType: 'Hybrid', bagCategory: 'Hybrid', quantity: 135, monthlyBagPrice: 30,
    }, userId);
    const outHybImm = await DeliveryChallanModel.findOne({ grnId: hybImm, billScope: 'OUTWARD' }).lean();
    expect(outHybImm?.rentCharge).toBe(2700); // Active cycle 2 only (30 - 10) * 135, never cycles 0 & 1
    expect(outHybImm?.billedHamaliAmount).toBe(0);

    await createDeliveryWithRetry(facilityId, {
      grnId: hybDef, date: now, bagType: 'Hybrid', bagCategory: 'Hybrid', quantity: 135, monthlyBagPrice: 30,
    }, userId);
    const outHybDef = await DeliveryChallanModel.findOne({ grnId: hybDef, billScope: 'OUTWARD' }).lean();
    expect(outHybDef?.rentCharge).toBe(4050); // Cycle 2 inclusive 30 * 135 (1350 deferred Hamali + 2700 net)
    expect(outHybDef?.billedHamaliAmount).toBe(1350);

    await createDeliveryWithRetry(facilityId, {
      grnId: sbImm, date: now, smallBags: 135, bigBags: 0,
    }, userId);
    const outSbImm = await DeliveryChallanModel.findOne({ grnId: sbImm, billScope: 'OUTWARD' }).lean();
    expect(outSbImm?.rentCharge).toBe(2700); // S/B post-repack cycle 2 only (20 * 135)

    const rpkHybImm = await DeliveryChallanModel.findOne({ grnId: hybImm, billScope: 'REPACK_NEW_BAGS' }).lean();
    expect(rpkHybImm?.rentCharge).toBe(1350);
    expect((outHybImm?.rentCharge ?? 0) + (rpkHybImm?.rentCharge ?? 0)).toBe(outHybDef?.rentCharge); // Immediate == Deferred post-repack outward parity (2700 + 1350 == 4050)
  });
});
