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
  it('charges ₹0 completed rent and only unbilled inward hamali on live-season prior stock', () => {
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

    expect(bill).toEqual({
      amount: 720,
      netRentAmount: 0,
      hamaliAmount: 720,
      hamaliBags: 36,
      hamaliRate: 20,
      smallBags: 36,
      bigBags: 0,
      bagType: 'S/B',
    });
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
    expect(completedSeasonBill?.amount).toBe(1000);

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
    expect(grn0005Old?.amount).toBe(200);
    expect(grn0005ImmediateNet).toBe(1000);
    expect(grn0005Old!.amount + grn0005ImmediateNet + 10 * 25).toBe(1450);
    expect(grn0005DeferredInclusive).toBe(1250);
    expect(grn0005Old!.amount + grn0005DeferredInclusive).toBe(1450);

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
    expect(grn0002Old?.amount).toBe(200);
    expect(grn0002ImmediateNet).toBe(1900);
    expect(grn0002Old!.amount + grn0002ImmediateNet + 20 * 25).toBe(2600);
    expect(grn0002DeferredInclusive).toBe(2400);
    expect(grn0002Old!.amount + grn0002DeferredInclusive).toBe(2600);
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

it('settles the three-month base once and only completed extra months, net of Hamali', () => {
  const at = (movementDate: string, completedRentThrough?: string) => computeRepackPriorStockBill({
    inwardDate: '2026-04-01', movementDate, completedRentThrough, effectiveRentType: 'Seasonal_3M',
    bagType: 'S', oldTotalBags: 10, oldSmallBags: 10, oldBigBags: 0, storageOnly: true,
    seasonalRates: { small: 62, big: 80 }, monthlyRates: { small: 10, big: 12 }, hamaliRate: 4,
  });
  expect(at('2026-06-15')).toBeNull();
  expect(at('2026-07-15')).toMatchObject({ amount: 580, hamaliAmount: 0 });
  expect(at('2026-07-25', '2026-07-15')).toBeNull();
  expect(at('2026-08-15', '2026-07-15')).toMatchObject({ amount: 60, hamaliAmount: 0 });
});

it('prices completed unpaid Hybrid prior stock once without renewal blocking or period multiplication and skips settled periods', () => {
  const unpaid = computeRepackPriorStockBill({
    inwardDate: '2024-03-01', movementDate: '2026-10-23', effectiveRentType: 'Seasonal',
    bagType: 'Hybrid', isHybrid: true, oldTotalBags: 100, oldSmallBags: 100, oldBigBags: 0,
    storageOnly: true, seasonalRates: { small: 110, big: 110 }, monthlyRates: { small: 110, big: 110 },
    bagPrice: 110, hamaliRate: 25,
  });
  expect(unpaid).toMatchObject({ amount: 8500, netRentAmount: 8500, hamaliAmount: 0 });

  expect(computeRepackPriorStockBill({
    inwardDate: '2026-04-01', movementDate: '2026-08-01', effectiveRentType: 'Seasonal',
    bagType: 'Hybrid', isHybrid: true, oldTotalBags: 100, oldSmallBags: 100, oldBigBags: 0,
    storageOnly: true, seasonalRates: { small: 110, big: 110 }, monthlyRates: { small: 110, big: 110 },
    bagPrice: 110, hamaliRate: 25,
  })).toBeNull();

  expect(computeRepackPriorStockBill({
    inwardDate: '2024-03-01', movementDate: '2026-10-23', effectiveRentType: 'Seasonal',
    bagType: 'Hybrid', isHybrid: true, oldTotalBags: 100, oldSmallBags: 100, oldBigBags: 0,
    storageOnly: true, seasonalRates: { small: 110, big: 110 }, monthlyRates: { small: 110, big: 110 },
    bagPrice: 110, hamaliRate: 25, storedRentAmount: 8500,
  })).toBeNull();
});
