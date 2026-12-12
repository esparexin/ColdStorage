import { describe, expect, it } from 'vitest';
import {
  computeRepackPriorStockBill,
  computeRepackedProspectiveRent,
} from '../repack-two-bill.js';
import {
  calculateBoundaryMonthlySubscription,
  resolveCompletedMonthlyPreRepackCycles,
} from '../monthly-boundary-pricing.js';

describe('repack-two-bill contracts SSOT', () => {
  it.each(['Seasonal', 'Seasonal_3M'] as const)('keeps net %s rent through repeated repacks', (rentType) => {
    const base = { rentType, resultingBagType: 'S' as const, hamaliRate: 5,
      newSmallBags: 100, newBigBags: 0, newTotalBags: 100, previousBagsForDerive: 100 };
    const first = computeRepackedProspectiveRent({ ...base, bagPrice: 100 });
    expect(first).toBe(9500);
    const second = computeRepackedProspectiveRent({ ...base, previousRentAmount: first });
    expect(second).toBe(9500);
    expect(computeRepackedProspectiveRent({ ...base, previousRentAmount: second,
      newTotalBags: 80, newSmallBags: 80 })).toBe(7600);
  });

  it('issues no charge on live-season prior stock', () => {
    const bill = computeRepackPriorStockBill({
      inwardDate: '2026-04-01',
      movementDate: '2026-06-15',
      effectiveRentType: 'Seasonal',
      bagType: 'S/B',
      oldTotalBags: 36,
      oldSmallBags: 36,
      oldBigBags: 0,
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 20, big: 30 },
      hamaliRate: 20,
      excludePeriodKeys: [],
      storedRentAmount: 4860,
    });

    expect(bill).toBeNull();
  });

  it('settles completed prior season less alreadyBilledAmount and returns null when all completed periods are excluded', () => {
    const completedSeasonBill = computeRepackPriorStockBill({
      inwardDate: '2025-04-01',
      movementDate: '2026-05-01',
      effectiveRentType: 'Seasonal',
      bagType: 'S/B',
      oldTotalBags: 10,
      oldSmallBags: 10,
      oldBigBags: 0,
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 20, big: 30 },
      hamaliRate: 20,
      excludePeriodKeys: ['JANUARY_2026', 'FEBRUARY_2026'],
      alreadyBilledAmount: 350,
    });
    expect(completedSeasonBill?.amount).toBe(800);

    const allCompletedExcluded = computeRepackPriorStockBill({
      inwardDate: '2025-04-01',
      movementDate: '2026-05-01',
      effectiveRentType: 'Seasonal',
      bagType: 'S/B',
      oldTotalBags: 10,
      oldSmallBags: 10,
      oldBigBags: 0,
      seasonalRates: { small: 135, big: 225 },
      monthlyRates: { small: 20, big: 30 },
      hamaliRate: 20,
      excludePeriodKeys: ['SEASON_2025', 'JANUARY_2026', 'FEBRUARY_2026'],
      alreadyBilledAmount: 350,
    });
    expect(allCompletedExcluded).toBeNull();
  });

  it('verifies GRN 0005 and GRN 0002 total obligation parity across Immediate (GENERATE) and Deferred (DEFER)', () => {
    const grn0005Old = computeRepackPriorStockBill({
      inwardDate: '2026-04-01',
      movementDate: '2026-06-15',
      effectiveRentType: 'Seasonal',
      bagType: 'S/B',
      oldTotalBags: 10,
      oldSmallBags: 10,
      oldBigBags: 0,
      seasonalRates: { small: 100, big: 150 },
      monthlyRates: { small: 20, big: 30 },
      hamaliRate: 20,
    });
    const grn0005ImmediateNet = computeRepackedProspectiveRent({
      rentType: 'Seasonal',
      resultingBagType: 'S/B',
      newTotalBags: 10,
      newSmallBags: 5,
      newBigBags: 5,
      smallBagPrice: 100,
      bigBagPrice: 150,
      hamaliRate: 25,
      hamaliGenerationMode: 'GENERATE',
    });
    const grn0005DeferredInclusive = computeRepackedProspectiveRent({
      rentType: 'Seasonal',
      resultingBagType: 'S/B',
      newTotalBags: 10,
      newSmallBags: 5,
      newBigBags: 5,
      smallBagPrice: 100,
      bigBagPrice: 150,
      hamaliRate: 25,
      hamaliGenerationMode: 'DEFER',
    });
    expect(grn0005Old).toBeNull();
    expect(grn0005ImmediateNet).toBe(1000);
    expect(grn0005ImmediateNet + 10 * 25).toBe(1250);
    expect(grn0005DeferredInclusive).toBe(grn0005ImmediateNet);

    const grn0002Old = computeRepackPriorStockBill({
      inwardDate: '2026-04-01',
      movementDate: '2026-06-15',
      effectiveRentType: 'Seasonal',
      bagType: 'S/B',
      oldTotalBags: 10,
      oldSmallBags: 10,
      oldBigBags: 0,
      seasonalRates: { small: 100, big: 150 },
      monthlyRates: { small: 20, big: 30 },
      hamaliRate: 20,
    });
    const grn0002ImmediateNet = computeRepackedProspectiveRent({
      rentType: 'Seasonal',
      resultingBagType: 'S/B',
      newTotalBags: 20,
      newSmallBags: 12,
      newBigBags: 8,
      smallBagPrice: 100,
      bigBagPrice: 150,
      hamaliRate: 25,
      hamaliGenerationMode: 'GENERATE',
    });
    const grn0002DeferredInclusive = computeRepackedProspectiveRent({
      rentType: 'Seasonal',
      resultingBagType: 'S/B',
      newTotalBags: 20,
      newSmallBags: 12,
      newBigBags: 8,
      smallBagPrice: 100,
      bigBagPrice: 150,
      hamaliRate: 25,
      hamaliGenerationMode: 'DEFER',
    });
    expect(grn0002Old).toBeNull();
    expect(grn0002ImmediateNet).toBe(1900);
    expect(grn0002ImmediateNet + 20 * 25).toBe(2400);
    expect(grn0002DeferredInclusive).toBe(grn0002ImmediateNet);
  });

  it('computes updated prospective rent even when prior stored rentAmount is 0 using fallback commodity rates', () => {
    const rent = computeRepackedProspectiveRent({
      rentType: 'Seasonal',
      resultingBagType: 'S/B',
      newTotalBags: 2,
      newSmallBags: 1,
      newBigBags: 1,
      previousRentAmount: 0,
      smallBagPrice: null,
      bigBagPrice: null,
      fallbackRates: { smallRate: 135, bigRate: 225 },
    });

    expect(rent).toBe(360);
  });

  it('skips completed pre-repack Monthly cycles and applies Hamali once on first eligible post-repack cycle', () => {
    const completed = resolveCompletedMonthlyPreRepackCycles('2026-04-01', '2026-06-15', '2026-06-20');
    expect(completed).toBe(2); // April & May completed; June is cycle 2 (active)
    expect(resolveCompletedMonthlyPreRepackCycles('2026-04-01', '2026-06-15', '2026-05-01')).toBe(0);

    const immediate = calculateBoundaryMonthlySubscription({
      inwardDate: '2026-04-01',
      deliveryDate: '2026-06-20',
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      smallBags: 0,
      bigBags: 0,
      totalBags: 135,
      cycle0Rates: { small: 30, big: 30, single: 30 },
      startCycleIndex: completed,
      firstEligibleCycleIndex: completed,
      hamaliRate: 10,
      isHamaliApplicable: true,
      hamaliAlreadySettled: true,
    });
    expect(immediate.cycles).toHaveLength(1);
    expect(immediate.totalRent).toBe(2700); // 135 * (30 - 10) for June only

    const deferred = calculateBoundaryMonthlySubscription({
      inwardDate: '2026-04-01',
      deliveryDate: '2026-06-20',
      bagType: 'Hybrid',
      bagCategory: 'Hybrid',
      smallBags: 0,
      bigBags: 0,
      totalBags: 135,
      cycle0Rates: { small: 30, big: 30, single: 30 },
      startCycleIndex: completed,
      firstEligibleCycleIndex: completed,
      hamaliRate: 10,
      isHamaliApplicable: true,
      hamaliAlreadySettled: false,
    });
    expect(deferred.cycles).toHaveLength(1);
    expect(deferred.totalRent).toBe(4050); // 135 * 30 inclusive on first eligible post-repack cycle
  });
});
