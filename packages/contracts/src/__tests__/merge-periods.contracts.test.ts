import { describe, expect, it } from 'vitest';
import { calculateOutwardSeasonalBreakdown } from '../seasonal-periods.js';
import {
  deriveHybridRateVisibility,
  isEligibleCurrentLiveSubscriptionGrn,
  resolveActiveSubscriptionPeriodKey,
  resolveCompletedMergePeriods,
  resolveMergeExcludedPeriodKeys,
} from '../merge-periods.js';

describe('merge-periods & active period SSOT contracts', () => {
  it('identifies active subscription period across season and extension months', () => {
    // March to December: main season
    expect(resolveActiveSubscriptionPeriodKey('2026-03-01')).toBe('SEASON_2026');
    expect(resolveActiveSubscriptionPeriodKey('2026-11-05')).toBe('SEASON_2026');
    expect(resolveActiveSubscriptionPeriodKey('2026-12-31')).toBe('SEASON_2026');

    // January: active Jan extension
    expect(resolveActiveSubscriptionPeriodKey('2026-01-15')).toBe('JANUARY_2026');

    // February: active Feb extension
    expect(resolveActiveSubscriptionPeriodKey('2026-02-15')).toBe('FEBRUARY_2026');
  });

  it('Scenario 1: Same season merge (both 2026) in Nov 2026 excludes active Season 2026', () => {
    const excluded = resolveMergeExcludedPeriodKeys({
      inwardDate: '2026-04-10',
      movementDate: '2026-11-05',
      targetGrnDate: '2026-04-01',
    });
    expect(excluded).toContain('SEASON_2026');

    // Zero completed periods prior to active Season 2026
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: '2026-04-10',
      deliveryDate: '2026-11-05',
      smallBags: 20,
      bigBags: 30,
      seasonalRates: { small: 100, big: 180 },
      monthlyRates: { small: 45, big: 65 },
      excludePeriodKeys: excluded,
    });
    expect(breakdown.totalRent).toBe(0);
    expect(breakdown.periods).toHaveLength(0);
  });

  it('Scenario 2: Multi-year merge (2023 Source + 2024 Target in Nov 2026) includes completed up to Feb 2026 and excludes Season 2026', () => {
    const sourceExcluded = resolveMergeExcludedPeriodKeys({
      inwardDate: '2023-05-10',
      movementDate: '2026-11-05',
      targetGrnDate: '2024-06-15',
    });

    // Active Season 2026 is strictly excluded
    expect(sourceExcluded).toContain('SEASON_2026');

    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: '2023-05-10',
      deliveryDate: '2026-11-05',
      smallBags: 10,
      bigBags: 20,
      seasonalRates: { small: 100, big: 180 },
      monthlyRates: { small: 45, big: 65 },
      excludePeriodKeys: sourceExcluded,
    });

    // Completed periods: Season 2023, Jan-Feb 2024, Season 2024, Jan-Feb 2025, Season 2025, Jan-Feb 2026
    expect(breakdown.periods.map((p) => p.periodKey)).toEqual([
      'SEASON_2023',
      'JANUARY_2024',
      'FEBRUARY_2024',
      'SEASON_2024',
      'JANUARY_2025',
      'FEBRUARY_2025',
      'SEASON_2025',
      'JANUARY_2026',
      'FEBRUARY_2026',
    ]);
    expect(breakdown.periods.find((p) => p.periodKey === 'SEASON_2026')).toBeUndefined();
  });

  it('Scenario 3: Merge during Jan 2026 excludes active January 2026 extension', () => {
    const excluded = resolveMergeExcludedPeriodKeys({
      inwardDate: '2024-06-15',
      movementDate: '2026-01-20',
      targetGrnDate: '2024-06-15',
    });

    expect(excluded).toContain('JANUARY_2026');

    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: '2024-06-15',
      deliveryDate: '2026-01-20',
      smallBags: 10,
      bigBags: 10,
      seasonalRates: { small: 100, big: 100 },
      monthlyRates: { small: 50, big: 50 },
      excludePeriodKeys: excluded,
    });

    // Completed: Season 2024, Jan 2025, Feb 2025, Season 2025
    expect(breakdown.periods.map((p) => p.periodKey)).toEqual([
      'SEASON_2024',
      'JANUARY_2025',
      'FEBRUARY_2025',
      'SEASON_2025',
    ]);
    expect(breakdown.periods.find((p) => p.periodKey === 'JANUARY_2026')).toBeUndefined();
  });

  it('Scenario 4: Deduplicates previously billed extensions without double-charging', () => {
    const billedKeys = ['SEASON_2024', 'JANUARY_2025'];
    const excluded = resolveMergeExcludedPeriodKeys({
      inwardDate: '2024-06-15',
      movementDate: '2026-11-05',
      targetGrnDate: '2026-03-01',
      billedExtensionKeys: billedKeys,
    });

    expect(excluded).toContain('SEASON_2024');
    expect(excluded).toContain('JANUARY_2025');
    expect(excluded).toContain('SEASON_2026');

    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: '2024-06-15',
      deliveryDate: '2026-11-05',
      smallBags: 10,
      bigBags: 0,
      seasonalRates: { small: 100, big: 100 },
      monthlyRates: { small: 50, big: 50 },
      excludePeriodKeys: excluded,
    });

    expect(breakdown.periods.map((p) => p.periodKey)).toEqual([
      'FEBRUARY_2025',
      'SEASON_2025',
      'JANUARY_2026',
      'FEBRUARY_2026',
    ]);
  });

  describe('deriveHybridRateVisibility', () => {
    it('Scenario A: Seasonal Rent, Inward earlier year, Outward later year -> shows both Seasonal and Monthly rate', () => {
      const vis = deriveHybridRateVisibility({
        rentType: 'Seasonal',
        inwardDate: '2023-04-15',
        deliveryDate: '2026-10-11',
      });
      expect(vis.showSeasonalRate).toBe(true);
      expect(vis.showMonthlyRate).toBe(true);
    });

    it('Scenario B: Seasonal Rent, Inward and Outward same calendar year -> shows only Seasonal rate', () => {
      const vis = deriveHybridRateVisibility({
        rentType: 'Seasonal',
        inwardDate: '2026-04-10',
        deliveryDate: '2026-11-05',
      });
      expect(vis.showSeasonalRate).toBe(true);
      expect(vis.showMonthlyRate).toBe(false);
    });

    it('Scenario B.1: Seasonal Rent, crossing Dec 31 into January extension -> shows both Seasonal and Monthly rate', () => {
      const vis = deriveHybridRateVisibility({
        rentType: 'Seasonal',
        inwardDate: '2026-03-20',
        deliveryDate: '2027-01-10',
      });
      expect(vis.showSeasonalRate).toBe(true);
      expect(vis.showMonthlyRate).toBe(true);
    });

    it('Scenario C: Monthly Rent -> shows only Monthly rate', () => {
      const vis = deriveHybridRateVisibility({
        rentType: 'Monthly',
        inwardDate: '2024-06-15',
        deliveryDate: '2026-11-05',
      });
      expect(vis.showSeasonalRate).toBe(false);
      expect(vis.showMonthlyRate).toBe(true);
    });
  });

  describe('isEligibleCurrentLiveSubscriptionGrn', () => {
    it('returns true for current-year Seasonal target inwarded in April and merged in June', () => {
      expect(isEligibleCurrentLiveSubscriptionGrn({
        inwardDate: '2026-04-10', asOfDate: '2026-06-15', rentType: 'Seasonal',
      })).toBe(true);
    });

    it('returns true for Jan/Feb target merged within same Jan/Feb, and false once March season starts (Jan-Feb completed)', () => {
      expect(isEligibleCurrentLiveSubscriptionGrn({
        inwardDate: '2026-01-15', asOfDate: '2026-01-20', rentType: 'Seasonal',
      })).toBe(true);
      expect(isEligibleCurrentLiveSubscriptionGrn({
        inwardDate: '2026-01-01', asOfDate: '2026-12-03', rentType: 'Seasonal',
      })).toBe(false);
      expect(isEligibleCurrentLiveSubscriptionGrn({
        inwardDate: '2026-02-10', asOfDate: '2026-11-28', rentType: 'Seasonal',
      })).toBe(false);
    });

    it('resolves completed periods accurately for Jan 2024, Jan 2026, and Jun 2026 merged in Dec 2026', () => {
      const jan24 = resolveCompletedMergePeriods({ inwardDate: '2024-01-01', movementDate: '2026-12-03' });
      expect(jan24.completedPeriods.map((p) => p.key)).toEqual([
        'JANUARY_2024', 'FEBRUARY_2024', 'SEASON_2024',
        'JANUARY_2025', 'FEBRUARY_2025', 'SEASON_2025',
        'JANUARY_2026', 'FEBRUARY_2026',
      ]);

      const jan26 = resolveCompletedMergePeriods({ inwardDate: '2026-01-01', movementDate: '2026-12-03' });
      expect(jan26.completedPeriods.map((p) => p.key)).toEqual(['JANUARY_2026', 'FEBRUARY_2026']);

      const jun26 = resolveCompletedMergePeriods({ inwardDate: '2026-06-01', movementDate: '2026-12-03' });
      expect(jun26.completedPeriods).toHaveLength(0);
    });

    it('returns true for current-year August target inwarded in Aug and merged in Aug or Nov', () => {
      expect(isEligibleCurrentLiveSubscriptionGrn({ inwardDate: '2026-08-01', asOfDate: '2026-08-15', rentType: 'Seasonal' })).toBe(true);
      expect(isEligibleCurrentLiveSubscriptionGrn({ inwardDate: '2026-08-10', asOfDate: '2026-11-28', rentType: 'Seasonal' })).toBe(true);
    });

    it('returns true for current-year Monthly target inwarded in current year', () => {
      expect(isEligibleCurrentLiveSubscriptionGrn({ inwardDate: '2026-05-10', asOfDate: '2026-07-15', rentType: 'Monthly' })).toBe(true);
    });

    it('returns false for previous-year 2023 target merged in 2026', () => {
      expect(isEligibleCurrentLiveSubscriptionGrn({ inwardDate: '2023-04-10', asOfDate: '2026-06-15', rentType: 'Seasonal' })).toBe(false);
    });

    it('returns false for previous-year Monthly target inwarded in 2024 and merged in 2026', () => {
      expect(isEligibleCurrentLiveSubscriptionGrn({ inwardDate: '2024-05-10', asOfDate: '2026-06-15', rentType: 'Monthly' })).toBe(false);
    });

    it('returns false when target has billed extensions', () => {
      expect(isEligibleCurrentLiveSubscriptionGrn({ inwardDate: '2026-04-10', asOfDate: '2026-06-15', rentType: 'Seasonal', hasBilledExtensions: true })).toBe(false);
    });
  });
});
