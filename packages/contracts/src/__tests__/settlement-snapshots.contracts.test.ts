import { describe, expect, it } from 'vitest';
import {
  computeRepackPriorStockBill,
  formatChallanBillTitle,
  formatChallanTransactionReason,
} from '../index.js';

describe('settlement bill rate snapshots and centralized challan labels', () => {
  it('returns unadjusted Hybrid Seasonal periodRatesByKey and bag rates on storageOnly settlement', () => {
    const bill = computeRepackPriorStockBill({
      inwardDate: '2024-03-01', movementDate: '2026-10-23', effectiveRentType: 'Seasonal',
      bagType: 'Hybrid', isHybrid: true, oldTotalBags: 100, oldSmallBags: 100, oldBigBags: 0, storageOnly: true,
      seasonalRates: { small: 110, big: 110 }, monthlyRates: { small: 110, big: 110 }, bagPrice: 110, hamaliRate: 25,
    });
    expect(bill).toMatchObject({
      amount: 51000, netRentAmount: 51000, hamaliAmount: 0,
      bagPrice: 110, seasonalBagPrice: 110, monthlyBagPrice: 110,
    });
    expect(Object.keys(bill?.periodRatesByKey ?? {})).toEqual([
      'SEASON_2024', 'JANUARY_2025', 'FEBRUARY_2025', 'SEASON_2025', 'JANUARY_2026', 'FEBRUARY_2026',
    ]);
    expect(bill?.periodRatesByKey?.SEASON_2024).toEqual({ small: 85, big: 85 });
  });

  it('returns S/B net periodRatesByKey and Monthly/Seasonal_3M agreed rates on storageOnly settlements', () => {
    const sbSeasonal = computeRepackPriorStockBill({
      inwardDate: '2025-03-01', movementDate: '2026-06-01', effectiveRentType: 'Seasonal', bagType: 'S/B',
      oldTotalBags: 10, oldSmallBags: 4, oldBigBags: 6, storageOnly: true,
      seasonalRates: { small: 120, big: 200 }, monthlyRates: { small: 50, big: 80 },
      smallBagPrice: 120, bigBagPrice: 200, hamaliRate: 25,
    });
    expect(sbSeasonal?.periodRatesByKey).toEqual({
      SEASON_2025: { small: 95, big: 175 }, JANUARY_2026: { small: 25, big: 55 }, FEBRUARY_2026: { small: 25, big: 55 },
    });
    expect(sbSeasonal).toMatchObject({ billedSmallRate: 120, billedBigRate: 200 });

    const monthlyHybrid = computeRepackPriorStockBill({
      inwardDate: '2026-01-05', movementDate: '2026-03-10', effectiveRentType: 'Monthly',
      bagType: 'Hybrid', isHybrid: true, oldTotalBags: 10, oldSmallBags: 10, oldBigBags: 0, storageOnly: true,
      seasonalRates: { small: 80, big: 80 }, monthlyRates: { small: 80, big: 80 }, bagPrice: 80, hamaliRate: 25,
    });
    expect(monthlyHybrid).toMatchObject({ amount: 1100, billedSmallRate: 80, monthlyBagPrice: 80 });
  });

  it('centralizes challan bill titles and transaction reasons', () => {
    expect(formatChallanBillTitle({ id: 'del-rpk-old-1', challanNumber: 'CHL-1' })).toBe('Old-Bags Bill · CHL-1');
    expect(formatChallanBillTitle({ id: 'del-mrg-1', challanNumber: 'CHL-2' })).toBe('Merge Settlement CHL-2');
    expect(formatChallanBillTitle({ id: 'del-1', challanNumber: 'CHL-3', gpNumber: 'GP-3' })).toBe('Gate Pass CHL-3 (GP-3)');
    expect(formatChallanTransactionReason({ id: 'del-trf-1' })).toBe('Ownership Transfer Settlement');
    expect(formatChallanTransactionReason({ id: 'del-rpk-1' })).toBe('Repacking Labor Charge');
  });
});
