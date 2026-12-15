import { describe, expect, it } from 'vitest';
import {
  computeRepackCharges,
  computeSortStep1Values,
  validateRepackOperation,
  validateSortConfirmation,
} from '../grnSorting.helper';

describe('grnSorting.helper - step computation helpers', () => {
  describe('computeSortStep1Values', () => {
    it('computes valid S/B totals and clears mismatch notice when sum equals stock', () => {
      const res = computeSortStep1Values({
        isHybrid: false,
        confirmedSmallBags: '10',
        confirmedBigBags: '15',
        totalWeight: '1250',
        availableBags: 25,
      });
      expect(res.parsedSmall).toBe(10);
      expect(res.parsedBig).toBe(15);
      expect(res.parsedBags).toBe(25);
      expect(res.parsedWeight).toBe(1250);
      expect(res.isFormValid).toBe(true);
      expect(res.liveMismatchNotice).toBeNull();
    });

    it('reports mismatch notice when both counts are filled and do not match stock', () => {
      const res = computeSortStep1Values({
        isHybrid: false,
        confirmedSmallBags: '10',
        confirmedBigBags: '10',
        totalWeight: '',
        availableBags: 25,
      });
      expect(res.isFormValid).toBe(false);
      expect(res.liveMismatchNotice).toContain('Sum of small (10) and big (10) bags (20)');
    });

    it('treats Hybrid as valid using full availableBags', () => {
      const res = computeSortStep1Values({
        isHybrid: true,
        confirmedSmallBags: '',
        confirmedBigBags: '',
        totalWeight: '',
        availableBags: 40,
      });
      expect(res.parsedBags).toBe(40);
      expect(res.isFormValid).toBe(true);
      expect(res.liveMismatchNotice).toBeNull();
    });
  });

  describe('computeRepackCharges', () => {
    it('retains the rate but ignores legacy charge selection', () => {
      expect(computeRepackCharges(true, '5', 100)).toEqual({
        parsedLaborRate: 5,
        sortingLaborCharge: 0,
        totalServiceCharge: 0,
      });
    });

    it('returns zero charges when hamali generation is deferred', () => {
      expect(computeRepackCharges(false, '5', 100)).toEqual({
        parsedLaborRate: 0,
        sortingLaborCharge: 0,
        totalServiceCharge: 0,
      });
    });
  });

  describe('centralized #332 PR 2 UI helpers', () => {
    it('accepts a Hybrid count before repacking without a price', () => {
      expect(validateSortConfirmation({ confirmedBagType: 'Hybrid', confirmedBags: 50 }, 'S/B', 50, false)).toBeNull();
    });

    it('requires an operator price at physical repacking', () => {
      expect(
        validateRepackOperation({
          resultingBagType: 'Hybrid',
          destinationChamber: 'CH-02',
          repackedQuantity: 50,
          rentType: 'Seasonal',
          requireHybridRates: true,
          remarks: 'Repacking hybrid',
        }),
      ).toContain('per-bag rate');
    });
  });
});
