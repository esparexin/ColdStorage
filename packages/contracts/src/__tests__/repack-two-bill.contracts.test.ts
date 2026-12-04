import { describe, expect, it } from 'vitest';
import {
  computeRepackPriorStockBill,
  computeRepackedProspectiveRent,
} from '../repack-two-bill.js';

describe('repack-two-bill contracts SSOT', () => {
  it('computes live-season Old-Bags Bill including inward hamali', () => {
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
      amount: 4860,
      smallBags: 36,
      bigBags: 0,
      bagType: 'S/B',
    });
  });

  it('excludes finalized extensions and subtracts alreadyBilledAmount', () => {
    const bill = computeRepackPriorStockBill({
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

    // Season 2026 renewal uses net seasonal rate (135 - 20 = 115) * 10 = 1150 + hamali already settled? wait:
    // Season 2025 excluded -> firstSeasonKey is SEASON_2025, not in periods, so additionalHamali = 0, gross = 1150
    // Subtract alreadyBilledAmount 350 -> 800
    expect(bill?.amount).toBe(800);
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
});
