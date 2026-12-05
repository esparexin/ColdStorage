import { describe, expect, it } from 'vitest';
import { resolveInclusiveBillingBreakdown } from '@cold-storage/contracts';
import { buildOutwardBreakdownState } from '../outwardRentBreakdownRows.helper';

describe('OutwardRentBreakdown canonical rows and internal accounting', () => {
  it('computes GRN 0001 S/B period rows totaling ₹1,580 while preserving internal ₹50 inclusive hamali accounting', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-01-02',
      deliveryDate: '2026-12-05',
      smallBags: 1,
      bigBags: 1,
      bagType: 'S/B',
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 1580,
      hamaliRate: 25,
      grnNumber: '0001',
    });

    expect(state.rows.map((r) => ({ title: r.title, amount: r.amount }))).toEqual([
      { title: '(2024) Jan - Feb', amount: 200 },
      { title: '(2024) Mar - Dec', amount: 360 },
      { title: '(2025) Jan - Feb', amount: 200 },
      { title: '(2025) Mar - Dec', amount: 310 },
      { title: '(2026) Jan - Feb', amount: 200 },
      { title: '(2026) Mar - Dec', amount: 310 },
    ]);
    expect(state.rows.some((r) => r.id === 'hamali-charges')).toBe(false);
    expect(state.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(1580);
    expect(state.totalAmount).toBe(1580);
    expect(state.netStorageRent).toBe(1530);
    expect(state.hamaliAmount).toBe(50);
    expect(state.additionalHamaliAmount).toBe(0);

    expect(
      resolveInclusiveBillingBreakdown({
        grossRentTotal: state.totalAmount,
        bags: 2,
        hamaliRate: 25,
        hasBilledStoragePeriod: true,
      }),
    ).toMatchObject({
      netStorageRent: 1530,
      inwardHamaliAmount: 50,
      additionalHamaliAmount: 0,
      totalAmount: 1580,
    });
  });

  it('computes GRN 0001 Hybrid partial (1 bag) and full (2 bags) rows totaling ₹895 and ₹1,790', () => {
    const partial = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-01-02',
      deliveryDate: '2026-12-05',
      smallBags: 1,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      seasonalBagPrice: 225,
      monthlyBagPrice: 45,
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 895,
      hamaliRate: 25,
      grnNumber: '0001',
    });

    expect(partial.rows.map((r) => ({ title: r.title, amount: r.amount }))).toEqual([
      { title: '(2024) Jan - Feb', amount: 90 },
      { title: '(2024) Mar - Dec', amount: 225 },
      { title: '(2025) Jan - Feb', amount: 90 },
      { title: '(2025) Mar - Dec', amount: 200 },
      { title: '(2026) Jan - Feb', amount: 90 },
      { title: '(2026) Mar - Dec', amount: 200 },
    ]);
    expect(partial.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(895);
    expect(partial.totalAmount).toBe(895);
    expect(partial.netStorageRent).toBe(870);
    expect(partial.hamaliAmount).toBe(25);
    expect(partial.additionalHamaliAmount).toBe(0);

    const full = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-01-02',
      deliveryDate: '2026-12-05',
      smallBags: 2,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      seasonalBagPrice: 225,
      monthlyBagPrice: 45,
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 1790,
      hamaliRate: 25,
      grnNumber: '0001',
    });

    expect(full.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(1790);
    expect(full.totalAmount).toBe(1790);
    expect(full.netStorageRent).toBe(1740);
    expect(full.hamaliAmount).toBe(50);
    expect(full.additionalHamaliAmount).toBe(0);
  });

  it('reconciles row sum to totalAmount when active season is excluded and Hamali Charges row is itemized', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2026-11-25',
      deliveryDate: '2026-11-27',
      smallBags: 1,
      bigBags: 0,
      bagType: 'S/B',
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 25,
      hamaliRate: 25,
      excludePeriodKeys: ['SEASON_2026'],
    });

    expect(state.rows).toHaveLength(1);
    expect(state.rows[0].id).toBe('hamali-charges');
    expect(state.rows[0].amount).toBe(25);
    expect(state.totalAmount).toBe(25);
    expect(state.additionalHamaliAmount).toBe(25);
  });
});
