import { describe, expect, it } from 'vitest';
import {
  calculateBoundaryMonthlySubscription,
  calculateOutwardSeasonalBreakdown,
  computeRepackPriorStockBill,
  createDeliverySchema,
  deliveryChallanSchema,
  resolveHybridAdjustableYears,
  resolveHybridPeriodRatesByKey,
  resolveHybridYearlyMonthlyRatesMap,
  resolveOutwardStorageContext,
  resolvePriorStockHybridAgreement,
  resolveRepackedLockedPeriodKeys,
  validateYearlyHybridRates,
} from '../index.js';

describe('hybrid-year-rates SSOT', () => {
  it('derives dynamic unsettled years and carries forward prior effective rates until explicitly adjusted', () => {
    const rows = resolveHybridAdjustableYears({
      rentType: 'Seasonal',
      inwardDate: '2024-01-01',
      operationalDate: '2026-12-30',
      baseSeasonalRate: 120,
      baseMonthlyRate: 80,
      yearlyHybridRates: { '2025': { seasonalRate: 140, monthlyRate: 90 } },
    });

    expect(rows).toEqual([
      {
        year: '2024', hasSeasonal: true, hasMonthly: true, seasonLocked: false, monthlyLocked: false,
        isAdjusted: false, seasonalRate: 120, monthlyRate: 80, carriedSeasonalRate: 120, carriedMonthlyRate: 80,
        periodKeys: ['JANUARY_2024', 'FEBRUARY_2024', 'SEASON_2024'],
      },
      {
        year: '2025', hasSeasonal: true, hasMonthly: true, seasonLocked: false, monthlyLocked: false,
        isAdjusted: true, seasonalRate: 140, monthlyRate: 90, carriedSeasonalRate: 120, carriedMonthlyRate: 80,
        periodKeys: ['JANUARY_2025', 'FEBRUARY_2025', 'SEASON_2025'],
      },
      {
        year: '2026', hasSeasonal: true, hasMonthly: true, seasonLocked: false, monthlyLocked: false,
        isAdjusted: false, seasonalRate: 140, monthlyRate: 90, carriedSeasonalRate: 140, carriedMonthlyRate: 90,
        periodKeys: ['JANUARY_2026', 'FEBRUARY_2026', 'SEASON_2026'],
      },
    ]);
  });

  it('produces exact periodRatesByKey preserving 1x first-period Hamali and integrates with calculateOutwardSeasonalBreakdown', () => {
    const periodRatesByKey = resolveHybridPeriodRatesByKey({
      inwardDate: '2024-01-01',
      operationalDate: '2026-12-30',
      baseSeasonalRate: 120,
      baseMonthlyRate: 80,
      yearlyHybridRates: { '2025': { seasonalRate: 140, monthlyRate: 90 } },
      hamaliRate: 25,
    });
    expect(periodRatesByKey).toEqual({
      JANUARY_2024: { small: 80, big: 80 },
      FEBRUARY_2024: { small: 55, big: 55 },
      SEASON_2024: { small: 95, big: 95 },
      JANUARY_2025: { small: 65, big: 65 },
      FEBRUARY_2025: { small: 65, big: 65 },
      SEASON_2025: { small: 115, big: 115 },
      JANUARY_2026: { small: 65, big: 65 },
      FEBRUARY_2026: { small: 65, big: 65 },
      SEASON_2026: { small: 115, big: 115 },
    });

    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: '2024-01-01',
      deliveryDate: '2026-12-30',
      smallBags: 1,
      bigBags: 0,
      seasonalRates: { small: 120, big: 120 },
      monthlyRates: { small: 80, big: 80 },
      hamaliRate: 25,
      periodRatesByKey,
    });
    // 80 + 55 + 95 + 65 + 65 + 115 + 65 + 65 + 115 = 720 (includes 1x 25 Hamali -> netStorageRent = 695)
    expect(breakdown.totalRent).toBe(720);
    expect(breakdown.netStorageRent).toBe(695);
    expect(breakdown.includedHamaliAmount).toBe(25);
    expect(breakdown.hamaliAmount).toBe(0);
  });

  it('protects repacked stock agreed active period while permitting adjustments on later unsettled years', () => {
    const lockedKeys = resolveRepackedLockedPeriodKeys({
      bagType: 'Hybrid',
      date: '2024-03-01',
      completedRentThrough: '2025-05-15',
      activeMovementId: 'mov-1',
      smallBagPrice: 120,
      bigBagPrice: 80,
    });
    expect(lockedKeys).toEqual(['SEASON_2025']);

    expect(validateYearlyHybridRates({
      rentType: 'Seasonal', inwardDate: '2024-03-01', operationalDate: '2026-12-30',
      completedRentThrough: '2025-05-15', lockedPeriodKeys: lockedKeys,
      yearlyHybridRates: { '2025': { seasonalRate: 150 } }, hamaliRate: 25,
    })).toBe('Seasonal rate adjustment is not applicable for 2025');

    expect(validateYearlyHybridRates({
      rentType: 'Seasonal', inwardDate: '2024-03-01', operationalDate: '2026-12-30',
      completedRentThrough: '2025-05-15', lockedPeriodKeys: lockedKeys,
      yearlyHybridRates: { '2026': { seasonalRate: 25 } }, hamaliRate: 25,
    })).toContain('must exceed the Hamali rate');

    expect(validateYearlyHybridRates({
      rentType: 'Seasonal', inwardDate: '2024-03-01', operationalDate: '2026-12-30',
      completedRentThrough: '2025-05-15', lockedPeriodKeys: lockedKeys,
      yearlyHybridRates: { '2026': { seasonalRate: 150, monthlyRate: 90 } }, hamaliRate: 25,
    })).toBeNull();
  });

  it('supports year-wise carry-forward in Monthly & Seasonal_3M subscriptions and storageOnly internal settlements', () => {
    const yearlyMonthlyMap = resolveHybridYearlyMonthlyRatesMap({
      rentType: 'Monthly',
      inwardDate: '2025-11-10',
      operationalDate: '2026-02-15',
      baseMonthlyRate: 30,
      yearlyHybridRates: { '2026': { monthlyRate: 40 } },
    });
    expect(yearlyMonthlyMap).toEqual({ '2025': 30, '2026': 40 });

    const monthlyOut = calculateBoundaryMonthlySubscription({
      inwardDate: '2025-11-10',
      deliveryDate: '2026-02-15',
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      smallBags: 10,
      bigBags: 0,
      totalBags: 10,
      cycle0Rates: { small: 30, big: 30, single: 30 },
      hamaliRate: 5,
      isHamaliApplicable: true,
      yearlyMonthlyRatesByYear: yearlyMonthlyMap,
    });
    // Cycles: Nov 10 (30 inclusive), Dec 10 (25 net), Jan 10 2026 (35 net), Feb 10 2026 (35 net) -> (30+25+35+35)*10 = 1250
    expect(monthlyOut.totalRent).toBe(1250);

    // Completed Monthly cycles (Nov & Dec 2025; Jan & Feb 2026 if movement is 2026-03-15 -> cycles 0,1,2,3 completed, cycle 4 active)
    const monthlyPrior = computeRepackPriorStockBill({
      inwardDate: '2025-11-10', movementDate: '2026-03-15', effectiveRentType: 'Monthly',
      bagType: 'Hybrid', isHybrid: true, oldTotalBags: 10, oldSmallBags: 10, oldBigBags: 0,
      storageOnly: true, seasonalRates: { small: 0, big: 0 }, monthlyRates: { small: 30, big: 30 },
      hamaliRate: 5, yearlyHybridRates: { '2026': { monthlyRate: 40 } },
    });
    // Nov(25)+Dec(25)+Jan2026(35)+Feb2026(35) = 120 * 10 = 1200 net, 0 Hamali
    expect(monthlyPrior).toMatchObject({ amount: 1200, netRentAmount: 1200, hamaliAmount: 0 });
  });

  it('normalizes legacy null snapshot fields to undefined while keeping input/response optional without null writes', () => {
    const req = createDeliverySchema.parse({
      grnId: 'grn-1',
      quantity: 5,
      yearlyHybridRates: { '2026': { seasonalRate: 140 } },
    });
    expect(req.yearlyHybridRates).toEqual({ '2026': { seasonalRate: 140 } });

    const reqOmitted = createDeliverySchema.parse({ grnId: 'grn-1', quantity: 5, yearlyHybridRates: null });
    expect(reqOmitted.yearlyHybridRates).toBeUndefined();
    expect('yearlyHybridRates' in reqOmitted && reqOmitted.yearlyHybridRates === null).toBe(false);

    const legacyDto = deliveryChallanSchema.parse({
      id: 'del-1', facilityId: 'fac-1', challanNumber: 'CHL-1', date: new Date('2026-12-30'),
      grnId: 'grn-1', grnNumber: '0001', customerId: 'c-1', customerName: 'Balaji',
      commodityId: 'cmd-1', commodityName: 'Mirchi', chamber: 'CH-1',
      smallBags: 5, bigBags: 0, totalBags: 5, status: 'ISSUED', issuedBy: 'u-1',
      yearlyHybridRates: null, periodRatesByKey: null,
      createdAt: new Date('2026-12-30'), updatedAt: new Date('2026-12-30'),
    });
    expect(legacyDto.yearlyHybridRates).toBeUndefined();
    expect(legacyDto.periodRatesByKey).toBeUndefined();
  });

  it('enforces locked repacked periods on Monthly/Seasonal_3M cycles, prior-stock pricing, and shared start context (F-02..F-05)', () => {
    const monthlyLocked = resolveRepackedLockedPeriodKeys({
      bagType: 'Hybrid', rentType: 'Monthly', date: '2025-12-10', sortedAt: '2025-12-15', isSorted: true, bagPrice: 80,
    });
    expect(monthlyLocked).toEqual(['SEASON_2025', 'CYCLE_0']);
    const monthlyRows = resolveHybridAdjustableYears({
      rentType: 'Monthly', inwardDate: '2025-12-10', operationalDate: '2026-02-20',
      baseSeasonalRate: 80, baseMonthlyRate: 80, lockedPeriodKeys: monthlyLocked,
    });
    expect(monthlyRows).toMatchObject([{ year: '2025', monthlyLocked: true }, { year: '2026', monthlyLocked: false }]);

    const s3mLocked = resolveRepackedLockedPeriodKeys({
      bagType: 'Hybrid', rentType: 'Seasonal_3M', date: '2025-12-10', sortedAt: '2025-12-15', isSorted: true, bagPrice: 120,
    });
    expect(s3mLocked).toEqual(['SEASON_2025', 'CYCLE_0']);

    const lockedPrior = computeRepackPriorStockBill({
      inwardDate: '2025-03-05', movementDate: '2026-12-30', effectiveRentType: 'Seasonal',
      bagType: 'Hybrid', isHybrid: true, oldTotalBags: 10, oldSmallBags: 10, oldBigBags: 0,
      seasonalRates: { small: 120, big: 120 }, monthlyRates: { small: 80, big: 80 },
      bagPrice: 120, hamaliRate: 25, intakeHamaliRate: 25, storageOnly: true,
      lockedPeriodKeys: ['SEASON_2025'], yearlyHybridRates: { '2025': { seasonalRate: 999 } },
    });
    expect(lockedPrior?.amount).toBe(2050); // 10*(120-25) + 10*(80-25)*2 = 2050 (2025 locked at 120)

    const grnSettled = { date: '2024-03-01', completedRentThrough: '2025-03-05', rentType: 'Seasonal' as const };
    expect(resolveOutwardStorageContext(grnSettled, true, '2025-03-05')).toEqual({
      inwardDate: '2025-03-05', completedRentThrough: undefined,
    });
    expect(resolveOutwardStorageContext({ ...grnSettled, rentType: 'Monthly' }, false, '2025-03-05')).toEqual({
      inwardDate: '2024-03-01', completedRentThrough: '2025-03-05',
    });

    expect(resolvePriorStockHybridAgreement(
      { date: '2024-03-01', bagType: 'Hybrid', rentType: 'Seasonal', bagPrice: 110 },
      { bagPrice: 999, seasonalBagPrice: 999, monthlyBagPrice: 70 },
    )).toEqual({ seasonalRate: 110, monthlyRate: 70, flatRate: 110 });
  });
});
