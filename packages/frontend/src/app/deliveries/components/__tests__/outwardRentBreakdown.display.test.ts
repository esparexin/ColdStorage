import { describe, expect, it } from 'vitest';
import { resolveInclusiveBillingBreakdown } from '@cold-storage/contracts';
import { calculateMergeSourceRentSummary } from '../../../grns/components/mergeRentAssessment.helper';
import { makeSourceGrn } from '../../../grns/components/__tests__/mergeRentAssessment.test-fixtures';
import { buildOutwardBreakdownState } from '../outwardRentBreakdownRows.helper';

describe('OutwardRentBreakdown canonical rows and internal accounting', () => {
  it('computes GRN 0001 S/B individual period rows totaling ₹1,280 with ₹1,230 rent + ₹50 hamali', () => {
    const state = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-01-02',
      deliveryDate: '2026-12-05',
      smallBags: 1,
      bigBags: 1,
      bagType: 'S/B',
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 1280,
      hamaliRate: 25,
      grnNumber: '0001',
    });

    expect(state.rows.map((r) => ({ title: r.title, amount: r.amount }))).toEqual([
      { title: 'Jan 2024', amount: 100 },
      { title: 'Feb 2024', amount: 50 },
      { title: '(2024) Mar - Dec', amount: 310 },
      { title: 'Jan 2025', amount: 50 },
      { title: 'Feb 2025', amount: 50 },
      { title: '(2025) Mar - Dec', amount: 310 },
      { title: 'Jan 2026', amount: 50 },
      { title: 'Feb 2026', amount: 50 },
      { title: '(2026) Mar - Dec', amount: 310 },
    ]);
    expect(state.rows.some((r) => r.id === 'hamali-charges')).toBe(false);
    expect(state.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(1280);
    expect(state.totalAmount).toBe(1280);
    expect(state.netStorageRent).toBe(1230);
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
      netStorageRent: 1230,
      inwardHamaliAmount: 50,
      additionalHamaliAmount: 0,
      totalAmount: 1280,
    });
  });

  it('computes GRN 0001 Hybrid (seasonal ₹225, monthly ₹100) totaling ₹1,075 for 1 bag and ₹2,150 for 2 bags', () => {
    const partial = buildOutwardBreakdownState({
      rentType: 'Seasonal',
      inwardDate: '2024-01-02',
      deliveryDate: '2026-12-05',
      smallBags: 1,
      bigBags: 0,
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      seasonalBagPrice: 225,
      monthlyBagPrice: 100,
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 1075,
      hamaliRate: 25,
      grnNumber: '0001',
    });

    expect(partial.rows.map((r) => ({ title: r.title, amount: r.amount }))).toEqual([
      { title: 'Jan 2024', amount: 100 },
      { title: 'Feb 2024', amount: 75 },
      { title: '(2024) Mar - Dec', amount: 200 },
      { title: 'Jan 2025', amount: 75 },
      { title: 'Feb 2025', amount: 75 },
      { title: '(2025) Mar - Dec', amount: 200 },
      { title: 'Jan 2026', amount: 75 },
      { title: 'Feb 2026', amount: 75 },
      { title: '(2026) Mar - Dec', amount: 200 },
    ]);
    expect(partial.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(1075);
    expect(partial.totalAmount).toBe(1075);
    expect(partial.netStorageRent).toBe(1050);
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
      monthlyBagPrice: 100,
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 40, big: 60 },
      totalRent: 2150,
      hamaliRate: 25,
      grnNumber: '0001',
    });

    expect(full.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(2150);
    expect(full.totalAmount).toBe(2150);
    expect(full.netStorageRent).toBe(2100);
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

it.each([0, 190])('keeps internal storage totals at ₹%i without a handling row or rate notice', (totalRent) => {
  const state = buildOutwardBreakdownState({
    rentType: 'Seasonal', inwardDate: '2026-04-01', deliveryDate: '2026-05-01',
    smallBags: 2, bigBags: 0, seasonalRates: { small: 100, big: 150 },
    monthlyRates: { small: 20, big: 30 }, hamaliRate: 5, totalRent, storageOnly: true,
  });
  expect(state.hamaliAmount).toBe(0);
  expect(state.totalAmount).toBe(totalRent);
  expect(state.rows.reduce((sum, row) => sum + row.amount, 0)).toBe(totalRent);
  expect(JSON.stringify(state.rows)).not.toMatch(/hamali/i);
});

it.each([
  ['2006', '2026-01-03', [50, 50, 0], 100],
  ['2007', '2025-02-07', [50, 310, 50, 50, 0], 460],
] as const)('shows only storage rates for merge GRN %s', (grnNumber, inwardDate, amounts, totalRent) => {
  const source = makeSourceGrn({
    grnNumber, date: new Date(inwardDate), bags: 2, closingBags: 2, smallBags: 1, bigBags: 1,
    isCompositionVerified: true, smallBagPrice: 135, bigBagPrice: 225, rentAmount: 0, hamaliRate: 25,
  });
  const assessment = calculateMergeSourceRentSummary({
    source, movementDate: '2026-12-12', isTargetGrn: grnNumber === '2006', targetGrnDate: '2026-01-03',
    commodity: { rates: [
      { id: 'm', commodityId: source.commodityId, rentType: 'Monthly', smallRate: 40, bigRate: 60, isActive: true },
    ] },
  });
  expect(assessment).toMatchObject({ totalAmountToPay: totalRent, totalRent, hamaliAmount: 0 });
  const state = buildOutwardBreakdownState({
    grnNumber, rentType: 'Seasonal', inwardDate, deliveryDate: '2026-12-12',
    smallBags: 1, bigBags: 1, seasonalRates: { small: 135, big: 225 },
    monthlyRates: { small: 40, big: 60 }, hamaliRate: assessment.hamaliRate, totalRent: assessment.netStorageRent, storageOnly: true,
    excludePeriodKeys: assessment.excludePeriodKeys, livePeriodLabel: '(2026) Mar - Dec',
  });
  expect(state.rows.map(row => row.amount)).toEqual(amounts);
  expect(state.rows[0].details).toContain('₹15');
  expect(state.rows[0].details).toContain('₹35');
  expect(JSON.stringify(state.rows)).not.toMatch(/hamali|adjustment/i);
  expect(state).toMatchObject({ hamaliAmount: 0, additionalHamaliAmount: 0, totalAmount: totalRent });
});
