import { describe, expect, it } from 'vitest';
import {
  calculateNetRentAmount,
  calculateOutwardSeasonalBreakdown,
  deriveNetStorageRate,
  formatInwardAgreedHamaliNotice,
  resolveCommodityHamaliRate,
  resolveEffectiveHamaliRate,
  resolveInclusiveBillingBreakdown,
  splitInclusiveRate,
} from '../index.js';

describe('Option A Path 2 - Shared Contracts Hamali Accounting SSOT', () => {
  describe('deriveNetStorageRate', () => {
    it('derives net storage rates for standard Small and Big bags', () => {
      // Small: ₹110 inclusive - ₹25 hamali = ₹85 net storage
      expect(deriveNetStorageRate(110, 25)).toBe(85);
      // Big: ₹185 inclusive - ₹25 hamali = ₹160 net storage
      expect(deriveNetStorageRate(185, 25)).toBe(160);
    });

    it('derives net storage rates for Hybrid bags', () => {
      // Hybrid: ₹210 inclusive - ₹25 hamali = ₹185 net storage
      expect(deriveNetStorageRate(210, 25)).toBe(185);
    });

    it('handles zero or missing hamali rate safely without deduction', () => {
      expect(deriveNetStorageRate(110, 0)).toBe(110);
      expect(deriveNetStorageRate(110, null)).toBe(110);
      expect(deriveNetStorageRate(110, undefined)).toBe(110);
      expect(deriveNetStorageRate(110, -10)).toBe(110);
    });

    it('clamps negative results to zero if inclusive rate is less than hamali', () => {
      expect(deriveNetStorageRate(20, 25)).toBe(0);
      expect(deriveNetStorageRate(0, 25)).toBe(0);
    });
  });

  describe('splitInclusiveRate', () => {
    it('splits gross rates into net storage and hamali components cleanly', () => {
      expect(splitInclusiveRate(110, 25)).toEqual({ netStorageRate: 85, hamaliComponent: 25 });
      expect(splitInclusiveRate(185, 25)).toEqual({ netStorageRate: 160, hamaliComponent: 25 });
      expect(splitInclusiveRate(210, 25)).toEqual({ netStorageRate: 185, hamaliComponent: 25 });
    });

    it('handles commodities without hamali', () => {
      expect(splitInclusiveRate(110, 0)).toEqual({ netStorageRate: 110, hamaliComponent: 0 });
      expect(splitInclusiveRate(110, null)).toEqual({ netStorageRate: 110, hamaliComponent: 0 });
    });
  });

  describe('calculateNetRentAmount', () => {
    it('calculates initial commitment for 10 Small + 8 Big Mirchi consignment (18 bags)', () => {
      const result = calculateNetRentAmount(
        {
          rentType: 'Seasonal',
          bags: 18,
          bagType: 'S/B',
          smallBags: 10,
          bigBags: 8,
          smallBagPrice: 110,
          bigBagPrice: 185,
        },
        25,
      );

      // Gross subscription: 10 * 110 + 8 * 185 = 2,580
      expect(result.grossRent).toBe(2580);
      // Inward handling labor component: 18 bags * ₹25 = 450
      expect(result.hamaliAmount).toBe(450);
      // Net Storage Rent: 2,580 - 450 = 2,130 (10 * 85 + 8 * 160)
      expect(result.netStorageRent).toBe(2130);
      expect(result.netStorageRent + result.hamaliAmount).toBe(result.grossRent);
    });

    it('calculates initial commitment for 100 Hybrid bags', () => {
      const result = calculateNetRentAmount(
        {
          rentType: 'Seasonal',
          bags: 100,
          bagType: 'Hybrid',
          bagPrice: 210,
        },
        25,
      );

      // Gross subscription: 100 * 210 = 21,000
      expect(result.grossRent).toBe(21000);
      // Inward handling labor: 100 * 25 = 2,500
      expect(result.hamaliAmount).toBe(2500);
      // Net Storage Rent: 21,000 - 2,500 = 18,500 (100 * 185)
      expect(result.netStorageRent).toBe(18500);
    });

    it('derives storage for each bundled monthly period and a single release charge', () => {
      const result = calculateNetRentAmount(
        {
          rentType: 'Monthly',
          bags: 10,
          bagPrice: 30,
          rentMonths: 2,
        },
        25,
      );

      // Two storage periods at ₹5 per bag and one potential ₹25 release per bag.
      expect(result.grossRent).toBe(600);
      expect(result.netStorageRent).toBe(100);
      expect(result.hamaliAmount).toBe(250);
    });
  });

  describe('calculateOutwardSeasonalBreakdown - Option A Path 2 Verification', () => {
    it('accurately resolves the user screenshot scenario (GRN 0023: 1 Small + 1 Big from 2024 to 2026)', () => {
      // User Consignment:
      // Inward Date: 2024-03-20
      // Outward Delivery Date: 2026-10-31
      // Withdrawing: 1 Small Bag, 1 Big Bag (Total 2 bags)
      // Commodity Rates: Small ₹110 (Gross), Big ₹185 (Gross), Hamali ₹25
      // Monthly Rates: Small ₹30, Big ₹40
      const breakdown = calculateOutwardSeasonalBreakdown({
        inwardDate: '2024-03-20',
        deliveryDate: '2026-10-31',
        smallBags: 1,
        bigBags: 1,
        seasonalRates: { small: 110, big: 185 },
        monthlyRates: { small: 30, big: 40 },
        hamaliRate: 25,
      });

      // 7 billing periods:
      // 1. (2024) Mar-Dec: 1 Small @ 110 + 1 Big @ 185 = 295 (First Eligible Subscription, Hamali Inclusive)
      // 2. Jan 2025:       1 Small @ 5 + 1 Big @ 15    = 20  (Subsequent Monthly Net Rate)
      // 3. Feb 2025:       1 Small @ 5 + 1 Big @ 15    = 20  (Subsequent Monthly Net Rate)
      // 4. (2025) Mar-Dec: 1 Small @ 85 + 1 Big @ 160  = 245 (Subsequent Seasonal Net Rate)
      // 5. Jan 2026:       1 Small @ 5 + 1 Big @ 15    = 20  (Subsequent Monthly Net Rate)
      // 6. Feb 2026:       1 Small @ 5 + 1 Big @ 15    = 20  (Subsequent Monthly Net Rate)
      // 7. (2026) Mar-Dec: 1 Small @ 85 + 1 Big @ 160  = 245 (Subsequent Seasonal Net Rate)
      expect(breakdown.periods).toHaveLength(7);

      expect(breakdown.periods[0].periodKey).toBe('SEASON_2024');
      expect(breakdown.periods[0].smallRate).toBe(110);
      expect(breakdown.periods[0].bigRate).toBe(185);
      expect(breakdown.periods[0].amount).toBe(295);

      expect(breakdown.periods[1].periodKey).toBe('JANUARY_2025');
      expect(breakdown.periods[1].amount).toBe(20);

      expect(breakdown.periods[2].periodKey).toBe('FEBRUARY_2025');
      expect(breakdown.periods[2].amount).toBe(20);

      expect(breakdown.periods[3].periodKey).toBe('SEASON_2025');
      expect(breakdown.periods[3].smallRate).toBe(85);
      expect(breakdown.periods[3].bigRate).toBe(160);
      expect(breakdown.periods[3].amount).toBe(245);

      expect(breakdown.periods[4].periodKey).toBe('JANUARY_2026');
      expect(breakdown.periods[4].amount).toBe(20);

      expect(breakdown.periods[5].periodKey).toBe('FEBRUARY_2026');
      expect(breakdown.periods[5].amount).toBe(20);

      expect(breakdown.periods[6].periodKey).toBe('SEASON_2026');
      expect(breakdown.periods[6].smallRate).toBe(85);
      expect(breakdown.periods[6].bigRate).toBe(160);
      expect(breakdown.periods[6].amount).toBe(245);

      // Storage Rent = 295 + 20 + 20 + 245 + 20 + 20 + 245 = 865.00
      expect(breakdown.storageRent).toBe(865);
      expect(breakdown.totalRent).toBe(865);

      // One-time Inward Hamali is already integral to the first eligible subscription
      expect(breakdown.hamaliAmount).toBe(0);

      // Total Payable = 865.00
      expect(breakdown.totalAmount).toBe(865);
    });

    it('preserves backward compatibility when hamaliRate is omitted', () => {
      const breakdown = calculateOutwardSeasonalBreakdown({
        inwardDate: '2024-03-20',
        deliveryDate: '2024-10-31',
        smallBags: 10,
        bigBags: 8,
        seasonalRates: { small: 110, big: 185 },
        monthlyRates: { small: 30, big: 40 },
      });

      // No hamaliRate passed -> uses gross rates directly (10*110 + 8*185 = 2,580)
      expect(breakdown.storageRent).toBe(2580);
      expect(breakdown.totalRent).toBe(2580);
      expect(breakdown.hamaliAmount).toBe(0);
      expect(breakdown.totalAmount).toBe(2580);
    });
  });

  describe('resolveCommodityHamaliRate', () => {
    it('uses commodity hamaliRate when applicable and overrides fallback rate', () => {
      expect(resolveCommodityHamaliRate({ isHamaliApplicable: true, hamaliRate: 25 }, 10)).toBe(25);
    });

    it('falls back to legacy rate only when commodity hamaliRate is absent or zero', () => {
      expect(resolveCommodityHamaliRate({ isHamaliApplicable: true, hamaliRate: 0 }, 15)).toBe(15);
      expect(resolveCommodityHamaliRate(null, 12)).toBe(12);
    });

    it('returns 0 when commodity explicitly sets isHamaliApplicable to false', () => {
      expect(resolveCommodityHamaliRate({ isHamaliApplicable: false, hamaliRate: 25 }, 15)).toBe(0);
    });
  });

  describe('resolveInclusiveBillingBreakdown', () => {
    it('extracts embedded hamali for GRN #0006 without double-charging (760 net + 40 hamali = 800)', () => {
      const bd = calculateOutwardSeasonalBreakdown({
        inwardDate: '2025-04-17',
        deliveryDate: '2026-12-03',
        smallBags: 1,
        bigBags: 1,
        seasonalRates: { small: 135, big: 225 },
        monthlyRates: { small: 40, big: 60 },
        hamaliRate: 20,
      });
      expect(bd.totalRent).toBe(800);
      expect(bd.netStorageRent).toBe(760);
      expect(bd.includedHamaliAmount).toBe(40);
      expect(bd.hamaliAmount).toBe(0);
      expect(bd.totalAmount).toBe(800);
    });

    it('adds no extra hamali on inclusive Monthly periods (2 months * ₹45 = ₹90 total)', () => {
      expect(resolveInclusiveBillingBreakdown({
        grossRentTotal: 90, bags: 1, hamaliRate: 25, hasBilledStoragePeriod: true, isRatesInclusiveOfHamali: true,
      })).toEqual({ netStorageRent: 65, inwardHamaliAmount: 25, additionalHamaliAmount: 0, totalAmount: 90 });
    });
  });

  describe('resolveEffectiveHamaliRate & formatInwardAgreedHamaliNotice', () => {
    it('prioritizes inward snapshot rate over updated commodity rate and formats simple notice', () => {
      const agreed = resolveEffectiveHamaliRate(20, { isHamaliApplicable: true, hamaliRate: 25 });
      expect(agreed).toBe(20);
      expect(formatInwardAgreedHamaliNotice(agreed, 25)).toBe(
        'Using inward agreed hamali rate (₹20/bag), not current commodity rate (₹25/bag).',
      );
      expect(formatInwardAgreedHamaliNotice(25, 25)).toBeNull();
      expect(resolveEffectiveHamaliRate(null, { isHamaliApplicable: true, hamaliRate: 25 })).toBe(25);
    });
  });
});

