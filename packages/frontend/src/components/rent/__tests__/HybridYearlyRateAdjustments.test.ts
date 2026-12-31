import { describe, expect, it } from 'vitest';
import { resolveHybridAdjustableYears } from '@cold-storage/contracts';
import { buildOutwardBreakdownState } from '../../../app/deliveries/components/outwardRentBreakdownRows.helper';

describe('Phase 4: Yearly Hybrid Rates Breakdown & Storage-Only Presentation', () => {
  it('computes year-wise Seasonal & Monthly Hybrid breakdown rows with carry-forward across 2024-2026', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-03-01',
      deliveryDate: '2026-12-30',
      smallBags: 2,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      seasonalBagPrice: 120,
      monthlyBagPrice: 80,
      yearlyHybridRates: { '2025': { seasonalRate: 140 }, '2026': { monthlyRate: 90 } },
      seasonalRates: { small: 120, big: 120 },
      monthlyRates: { small: 80, big: 80 },
      totalRent: 1180,
      hamaliRate: 25,
    });

    expect(state.rows.map((r) => ({ title: r.title, amount: r.amount }))).toEqual([
      { title: '(2024) Mar - Dec', amount: 240 },
      { title: 'Jan - Feb 2025', amount: 220 },
      { title: '(2025) Mar - Dec', amount: 230 },
      { title: 'Jan - Feb 2026', amount: 260 },
      { title: '(2026) Mar - Dec', amount: 230 },
    ]);
    expect(state.totalAmount).toBe(1180);
    expect(state.netStorageRent).toBe(1130);
    expect(state.hamaliAmount).toBe(50);
  });

  it('renders storage-only internal settlement rows with 0 Hamali and no artificial adjustment line', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-03-01',
      deliveryDate: '2026-12-30',
      smallBags: 10,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      seasonalBagPrice: 110,
      monthlyBagPrice: 110,
      yearlyHybridRates: { '2025': { seasonalRate: 130 }, '2026': { monthlyRate: 70 } },
      seasonalRates: { small: 110, big: 110 },
      monthlyRates: { small: 110, big: 110 },
      excludePeriodKeys: ['SEASON_2026'],
      totalRent: 4500,
      hamaliRate: 25,
      storageOnly: true,
    });

    expect(state.hamaliAmount).toBe(0);
    expect(state.totalAmount).toBe(4500);
    expect(state.rows.some((r) => r.id === 'storage-adjustment' || r.id === 'hamali-charges')).toBe(false);
    expect(state.rows.map((r) => ({ title: r.title, amount: r.amount }))).toEqual([
      { title: '(2024) Mar - Dec', amount: 850 },
      { title: 'Jan - Feb 2025', amount: 1700 },
      { title: '(2025) Mar - Dec', amount: 1050 },
      { title: 'Jan - Feb 2026', amount: 900 },
    ]);
  });

  it('derives locked periods and carry-forward rates for adjustable subsequent years only', () => {
    const rows = resolveHybridAdjustableYears({
      rentType: 'Seasonal',
      inwardDate: '2024-03-01',
      operationalDate: '2026-12-30',
      completedRentThrough: '2025-03-05',
      lockedPeriodKeys: ['SEASON_2025'],
      baseSeasonalRate: 120,
      baseMonthlyRate: 80,
      yearlyHybridRates: { '2026': { seasonalRate: 150 } },
    });
    expect(rows.find((r) => r.year === '2025')?.seasonLocked).toBe(true);
    expect(rows.find((r) => r.year === '2026')).toMatchObject({
      seasonLocked: false, monthlyLocked: false, carriedSeasonalRate: 120, carriedMonthlyRate: 80, seasonalRate: 150, monthlyRate: 80,
    });
  });
});
