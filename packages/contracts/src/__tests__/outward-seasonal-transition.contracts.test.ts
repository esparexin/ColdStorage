import { describe, expect, it } from 'vitest';
import {
  resolveActiveGrnRateType, resolveInwardRentType, deriveHybridRateVisibility,
  shouldEvaluateSeasonalBreakdown,
  calculateOutwardSeasonalBreakdown,
  resolveEffectiveGrnRentType,
  toKolkataDateParts,
} from '../index.js';

describe('Outward Seasonal Transition SSOT Contracts Tests', () => {
  it('keeps the calendar agreement and switches its running rate at Kolkata midnight', () => {
    expect(resolveInwardRentType('Seasonal', 'Monthly')).toBe('Seasonal');
    expect(resolveInwardRentType('Seasonal', 'Seasonal_3M')).toBe('Seasonal');
    expect(resolveInwardRentType('Seasonal_3M', 'Monthly')).toBe('Monthly');
    expect(resolveInwardRentType('Seasonal_3M', 'Seasonal_3M')).toBe('Seasonal_3M');
    const rate = (asOfDate: string) => resolveActiveGrnRateType({ rentType: 'Seasonal', inwardDate: '2023-12-01', asOfDate });
    expect(rate('2023-12-31T18:29:59Z')).toBe('Seasonal');
    expect(rate('2023-12-31T18:30:00Z')).toBe('Monthly');
    expect(rate('2024-02-29T18:29:59Z')).toBe('Monthly');
    expect(rate('2024-02-29T18:30:00Z')).toBe('Seasonal');
    expect(rate('2025-02-28')).toBe('Monthly');
    expect(rate('2025-03-01')).toBe('Seasonal');
  });

  describe('toKolkataDateParts', () => {
    it('accurately parses UTC ISO midnight IST string (2025-12-31T18:30:00.000Z -> 2026-01-01)', () => {
      const parts = toKolkataDateParts('2025-12-31T18:30:00.000Z');
      expect(parts).not.toBeNull();
      expect(parts?.year).toBe(2026);
      expect(parts?.month).toBe(0); // January
      expect(parts?.day).toBe(1);
      expect(parts?.ymd).toBe('2026-01-01');
    });

    it('accurately parses calendar date string (2026-01-01)', () => {
      const parts = toKolkataDateParts('2026-01-01');
      expect(parts).not.toBeNull();
      expect(parts?.year).toBe(2026);
      expect(parts?.month).toBe(0);
      expect(parts?.day).toBe(1);
      expect(parts?.ymd).toBe('2026-01-01');
    });

    it('returns null for empty or invalid dates', () => {
      expect(toKolkataDateParts(null)).toBeNull();
      expect(toKolkataDateParts(undefined)).toBeNull();
      expect(toKolkataDateParts('invalid-date')).toBeNull();
    });
  });

  describe('resolveEffectiveGrnRentType', () => {
    it('resolves Seasonal lot as Seasonal', () => {
      expect(resolveEffectiveGrnRentType({ rentType: 'Seasonal' })).toBe('Seasonal');
      expect(resolveEffectiveGrnRentType({ rentType: 'Seasonal_3M' })).toBe('Seasonal_3M');
    });

    it('resolves Jan Monthly lot before March 1 as Monthly', () => {
      const rentType = resolveEffectiveGrnRentType({
        rentType: 'Monthly',
        inwardDate: '2026-01-01',
        asOfDate: '2026-02-15',
        hasSeasonalRates: true,
      });
      expect(rentType).toBe('Monthly');
    });

    it('resolves GRN 0005 (Jan 01 Monthly) on/after March 1 as Seasonal', () => {
      const rentType = resolveEffectiveGrnRentType({
        rentType: 'Monthly',
        inwardDate: '2026-01-01',
        asOfDate: '2026-11-06',
        hasSeasonalRates: true,
      });
      expect(rentType).toBe('Seasonal');
    });

    it('resolves GRN 0005 with UTC database timestamp (2025-12-31T18:30:00.000Z) as Seasonal', () => {
      const rentType = resolveEffectiveGrnRentType({
        rentType: 'Monthly',
        inwardDate: '2025-12-31T18:30:00.000Z',
        asOfDate: '2026-11-06',
        hasSeasonalRates: true,
      });
      expect(rentType).toBe('Seasonal');
    });

    it('resolves summer Monthly lot (June inward) as Monthly', () => {
      const rentType = resolveEffectiveGrnRentType({
        rentType: 'Monthly',
        inwardDate: '2026-06-01',
        asOfDate: '2026-09-01',
        hasSeasonalRates: true,
      });
      expect(rentType).toBe('Monthly');
    });
  });
  describe('shouldEvaluateSeasonalBreakdown', () => {
    it('always evaluates seasonal breakdown for Seasonal and Seasonal_3M', () => {
      expect(shouldEvaluateSeasonalBreakdown({ rentType: 'Seasonal' })).toBe(true);
      expect(shouldEvaluateSeasonalBreakdown({ rentType: 'Seasonal_3M' })).toBe(true);
    });

    it('Scenario 1: Jan inward to Jan outward under Monthly remains pure monthly (1 month)', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2026-01-10',
        deliveryDate: '2026-01-20',
        hasSeasonalRates: true,
      });
      expect(result).toBe(false);
    });

    it('Scenario 2: Jan inward to Feb outward under Monthly remains pure monthly (2 months combined)', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2026-01-10',
        deliveryDate: '2026-02-20',
        hasSeasonalRates: true,
      });
      expect(result).toBe(false);
    });

    it('Scenario 3: Jan inward to Mar 1 outward under Monthly transitions to seasonal breakdown', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2026-01-10',
        deliveryDate: '2026-03-01',
        hasSeasonalRates: true,
      });
      expect(result).toBe(true);
    });

    it('Scenario 3b: Jan inward to Nov outward (GRN 0005) under Monthly transitions to seasonal breakdown', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2026-01-01',
        deliveryDate: '2026-11-02',
        hasSeasonalRates: true,
      });
      expect(result).toBe(true);
    });

    it('Scenario 3c: Jan inward UTC timestamp (2025-12-31T18:30:00.000Z) to Nov outward (GRN 0005) under Monthly transitions to seasonal breakdown', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2025-12-31T18:30:00.000Z',
        deliveryDate: '2026-11-02',
        hasSeasonalRates: true,
      });
      expect(result).toBe(true);
    });

    it('Feb inward to April outward under Monthly transitions to seasonal breakdown', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2026-02-15',
        deliveryDate: '2026-04-10',
        hasSeasonalRates: true,
      });
      expect(result).toBe(true);
    });

    it('Summer inward (June to August) under Monthly does not cross pre-season and remains pure monthly', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2026-06-01',
        deliveryDate: '2026-08-15',
        hasSeasonalRates: true,
      });
      expect(result).toBe(false);
    });

    it('returns false if seasonal rates are explicitly absent', () => {
      const result = shouldEvaluateSeasonalBreakdown({
        rentType: 'Monthly',
        inwardDate: '2026-01-01',
        deliveryDate: '2026-11-02',
        hasSeasonalRates: false,
      });
      expect(result).toBe(false);
    });
  });

  describe('calculateOutwardSeasonalBreakdown on transition', () => {
    it('calculates Jan-Feb monthly + full seasonal total for Jan inward delivered in Nov', () => {
      const breakdown = calculateOutwardSeasonalBreakdown({
        inwardDate: '2026-01-01',
        deliveryDate: '2026-11-02',
        smallBags: 1,
        bigBags: 1,
        seasonalRates: { small: 125, big: 205 },
        monthlyRates: { small: 45, big: 65 },
      });

      expect(breakdown.periods).toHaveLength(3);
      // Period 1: Jan (1 Small * 45 + 1 Big * 65 = 110)
      expect(breakdown.periods[0].periodKey).toBe('JANUARY_2026');
      expect(breakdown.periods[0].amount).toBe(110);

      // Period 2: Feb (1 Small * 45 + 1 Big * 65 = 110)
      expect(breakdown.periods[1].periodKey).toBe('FEBRUARY_2026');
      expect(breakdown.periods[1].amount).toBe(110);

      // Period 3: Season 2026 (1 Small * 125 + 1 Big * 205 = 330)
      expect(breakdown.periods[2].periodKey).toBe('SEASON_2026');
      expect(breakdown.periods[2].amount).toBe(330);

      // Total = 110 + 110 + 330 = 550
      expect(breakdown.totalRent).toBe(550);
    });
  });

  describe('deriveHybridRateVisibility with transition', () => {
    it('shows both seasonal and monthly rates when Monthly GRN crosses into Season', () => {
      const visibility = deriveHybridRateVisibility({
        rentType: 'Monthly',
        inwardDate: '2026-01-01',
        deliveryDate: '2026-11-02',
        hasSeasonalRates: true,
      });
      expect(visibility.showSeasonalRate).toBe(true);
      expect(visibility.showMonthlyRate).toBe(true);
    });

    it('shows only monthly rate when Monthly GRN is delivered in January', () => {
      const visibility = deriveHybridRateVisibility({
        rentType: 'Monthly',
        inwardDate: '2026-01-01',
        deliveryDate: '2026-01-20',
        hasSeasonalRates: true,
      });
      expect(visibility.showSeasonalRate).toBe(false);
      expect(visibility.showMonthlyRate).toBe(true);
    });
  });
});

