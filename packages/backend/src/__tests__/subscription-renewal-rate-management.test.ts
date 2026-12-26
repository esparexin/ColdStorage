import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { RentExtensionModel } from '../database/models/rent-extension.model.js';
import { commodityRateService } from '../modules/commodities/commodity-rate.service.js';
import { commodityService } from '../modules/commodities/commodity.service.js';
import { createDeliveryWithRetry } from '../modules/delivery/handlers/create-delivery.handler.js';
import { createGrn } from '../modules/grn/handlers/create-grn.handler.js';
import { rentExtensionService } from '../modules/rent/rent-extension.service.js';
import { rentService } from '../modules/rent/rent.service.js';
import { resetAllFinancialCollections } from './helpers/lifecycle-testkit.js';
import { seedOrganizationSettings } from './helpers/rent-fixtures.js';
import { connectToTestDatabase, disconnectTestDatabase } from './helpers/stock-reset.js';

describe('Subscription Renewal Rate Management (Phase 2E.1)', { timeout: 35000 }, () => {
  const facilityId = 'fac-srr';
  const customerId = 'cust-srr';
  const userId = 'usr-srr';
  const commodityId = 'cmd-srr-mirchi';
  const originalEnv = process.env.ALLOW_HISTORICAL_TESTING_DATES;
  let seq = 6000;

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
    await FacilityModel.create({ id: facilityId, name: 'SRR Facility', code: 'SRR', isActive: true });
    await CustomerModel.create({ id: customerId, name: 'Renewal Farmer', facilityIds: [facilityId], isActive: true });
    await CommodityModel.create({
      id: commodityId, name: 'Mirchi', normalizedName: 'mirchi', isActive: true, isHamaliApplicable: true, hamaliRate: 20,
    });
    await commodityRateService.upsertRateBatch(commodityId, [
      { commodityId, rentType: 'Seasonal', smallRate: 100, bigRate: 150, effectiveFrom: new Date('2025-04-01') },
      { commodityId, rentType: 'Monthly', smallRate: 30, bigRate: 45, effectiveFrom: new Date('2025-04-01') },
    ]);
  });

  it('prices Source GRN 0007 (6S, agreed Hamali ₹25, Monthly ₹30/S & ₹45/B) at exact ₹660 across approved periods', async () => {
    await commodityService.updateCommodity(commodityId, { hamaliRate: 25, effectiveFrom: new Date('2025-04-02') });
    const { grn } = await createGrn(facilityId, {
      grnNumber: '0007-SRR', date: new Date('2025-04-03'), customerId, commodityId,
      chamber: 'CH-01', bags: 6, bagType: 'S/B', smallBags: 6, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 600, smallBagPrice: 100, bigBagPrice: 150,
    }, userId);

    const saved = await GrnModel.findOne({ id: grn.id }).lean();
    expect(saved?.smallBagPrice).toBe(100);
    expect(saved?.hamaliRate).toBe(25);
    expect(saved?.hamaliAmount).toBe(150);

    // Approved elapsed periods through Feb 2026: SEASON_2025 (₹600) + JAN_2026 (6*30=₹180) + FEB_2026 (6*30=₹180) = ₹960
    const del = await createDeliveryWithRetry(facilityId, {
      grnId: grn.id, date: new Date('2026-02-15'), smallBags: 6, bigBags: 0,
    }, userId);
    expect(del.delivery.rentCharge).toBe(660);
    expect(del.delivery.billedHamaliAmount).toBe(150);
    expect(del.delivery.billedNetRentAmount).toBe(510);
    expect((await rentService.getRentSummary(facilityId, grn.id)).totalDue).toBe(660);
  });

  it('uses Seasonal & Monthly boundary-effective rates for delayed billing across rate increases and decreases without duplicate Hamali', async () => {
    const { grn: extGrn } = await createGrn(facilityId, {
      grnNumber: `EXT-${++seq}`, date: new Date('2025-04-01'), customerId, commodityId,
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 1000, smallBagPrice: 100, bigBagPrice: 150,
    }, userId);
    const { grn: outGrn } = await createGrn(facilityId, {
      grnNumber: `OUT-${++seq}`, date: new Date('2025-04-01'), customerId, commodityId,
      chamber: 'CH-01', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 1000, smallBagPrice: 100, bigBagPrice: 150,
    }, userId);

    // 2026-02-01 (before 2026-03-01 S2 boundary): increase Seasonal 120/170, Monthly 40/55, Hamali 25
    await commodityService.updateCommodity(commodityId, { hamaliRate: 25, effectiveFrom: new Date('2026-02-01') });
    await commodityRateService.upsertRateBatch(commodityId, [
      { commodityId, rentType: 'Seasonal', smallRate: 120, bigRate: 170, effectiveFrom: new Date('2026-02-01') },
      { commodityId, rentType: 'Monthly', smallRate: 40, bigRate: 55, effectiveFrom: new Date('2026-02-01') },
    ]);

    // 2026-05-01 (AFTER 2026-03-01 S2 boundary, BEFORE delayed billing): decrease Hamali to 15 then Seasonal 90/140, Monthly 25/40
    await commodityService.updateCommodity(commodityId, { hamaliRate: 15, effectiveFrom: new Date('2026-05-01') });
    await commodityRateService.upsertRateBatch(commodityId, [
      { commodityId, rentType: 'Seasonal', smallRate: 90, bigRate: 140, effectiveFrom: new Date('2026-05-01') },
      { commodityId, rentType: 'Monthly', smallRate: 25, bigRate: 40, effectiveFrom: new Date('2026-05-01') },
    ]);

    // 1. Delayed RentExtension finalization honors exact boundary dates (subsequent renewals deduct boundary Hamali)
    const janExt = await rentExtensionService.finalizeExtension(facilityId, { grnId: extGrn.id, seasonYear: 2025, period: 'JANUARY' }, userId);
    const febExt = await rentExtensionService.finalizeExtension(facilityId, { grnId: extGrn.id, seasonYear: 2025, period: 'FEBRUARY' }, userId);
    const s2Ext = await rentExtensionService.finalizeExtension(facilityId, { grnId: extGrn.id, seasonYear: 2026, period: 'SEASON' }, userId);
    expect(janExt.finalAmount).toBe(100); // 10 * (30 - 20)
    expect(febExt.finalAmount).toBe(150); // 10 * (40 - 25)
    expect(s2Ext.finalAmount).toBe(950); // 10 * (120 - 25)
    expect(await RentExtensionModel.countDocuments({ grnId: extGrn.id })).toBe(3);

    // 2. Delayed full outward delivery on 2026-06-01 uses identical boundary rates: S1(800) + Jan(100) + Feb(150) + S2(950) + Hamali(150) = 2150
    const delayedDel = await createDeliveryWithRetry(facilityId, {
      grnId: outGrn.id, date: new Date('2026-06-01'), smallBags: 10, bigBags: 0,
    }, userId);
    expect(delayedDel.delivery.rentCharge).toBe(2150);
    expect(delayedDel.delivery.billedHamaliAmount).toBe(150);
    expect(delayedDel.delivery.billedNetRentAmount).toBe(2000);

    // 3. New Direct Inward on 2026-06-01 captures latest persisted controller rate ₹90/₹140 and Hamali ₹15
    const { grn: freshInward } = await createGrn(facilityId, {
      grnNumber: `NEW-${++seq}`, date: new Date('2026-06-01'), customerId, commodityId,
      chamber: 'CH-02', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 900, smallBagPrice: 90, bigBagPrice: 140,
    }, userId, { requireRates: true });
    expect(freshInward.smallBagPrice).toBe(90);
    expect(freshInward.hamaliRate).toBe(15);
    expect(freshInward.hamaliAmount).toBe(150);

    // 4. Omitted/deferred legacy intake preserves null bag prices without auto-filling controller rates
    const { grn: deferredInward } = await createGrn(facilityId, {
      grnNumber: `DEF-${++seq}`, date: new Date('2026-06-01'), customerId, commodityId,
      chamber: 'CH-02', bags: 10, bagType: 'S/B', smallBags: 10, bigBags: 0,
      rentType: 'Seasonal', rentAmount: 0,
    }, userId);
    expect(deferredInward.smallBagPrice).toBeNull();
    expect(deferredInward.bigBagPrice).toBeNull();
  });

  it('prices Monthly cycle renewals at each cycle start boundary rate rather than final live rate', async () => {
    await CommodityModel.updateOne({ id: commodityId }, { $set: { seasonDuration: 'Seasonal_3M' } });
    const { grn: mGrn } = await createGrn(facilityId, {
      grnNumber: `MON-${++seq}`, date: new Date('2026-04-01'), customerId, commodityId,
      chamber: 'CH-01', bags: 15, bagType: 'S+B', smallBags: 10, bigBags: 5,
      rentType: 'Monthly', rentAmount: 525, smallBagPrice: 30, bigBagPrice: 45,
    }, userId);

    // Cycle 1 boundary (2026-05-01): increase to 40/55
    await commodityRateService.upsertRate(commodityId === mGrn.commodityId ? {
      commodityId, rentType: 'Monthly', smallRate: 40, bigRate: 55, effectiveFrom: new Date('2026-05-01'),
    } : { commodityId, rentType: 'Monthly', smallRate: 40, bigRate: 55 });
    // After Cycle 2 boundary (2026-06-15): drop to 25/40
    await commodityRateService.upsertRate({
      commodityId, rentType: 'Monthly', smallRate: 25, bigRate: 40, effectiveFrom: new Date('2026-06-15'),
    });

    // Delayed delivery 2026-07-05 spans 4 cycles: Apr(30/45=525) + May(40/55=675) + Jun(40/55=675) + Jul(25/40=450) = 2325
    const del = await createDeliveryWithRetry(facilityId, {
      grnId: mGrn.id, date: new Date('2026-07-05'), smallBags: 10, bigBags: 5,
    }, userId);
    const challan = await DeliveryChallanModel.findOne({ id: del.delivery.id }).lean();
    // Apr (525 inclusive) + May (375 net) + Jun (375 net) + Jul (150 net) = 1425
    expect(challan?.rentCharge).toBe(1425);
  });
});
