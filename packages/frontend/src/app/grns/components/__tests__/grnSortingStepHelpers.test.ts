import { describe, expect, it } from 'vitest';
import type { Commodity, Grn } from '@cold-storage/contracts';
import {
  computeRepackCharges,
  computeSortStep1Values,
  estimateSortHistoricalDues,
  resolveSortingHybridPrefill,
  validateApplicableHybridRates,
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
    it('computes sorting labor and total service charge when customer agrees', () => {
      expect(computeRepackCharges(true, '5', 100)).toEqual({
        parsedLaborRate: 5,
        sortingLaborCharge: 500,
        totalServiceCharge: 500,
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
    const baseGrn = {
      id: 'grn-0006',
      facilityId: 'fac-1',
      grnNumber: '0006',
      inwardReceiptNumber: 'RCPT-0006',
      date: new Date('2026-12-01'),
      customerId: 'cust-1',
      customerName: 'Balaji',
      commodityId: 'cmd-mirchi',
      commodityName: 'Mirchi',
      chamber: 'CH-01',
      bags: 50,
      bagType: 'S/B',
      smallBags: 30,
      bigBags: 20,
      rentType: 'Seasonal',
      rentAmount: 6250,
      smallBagPrice: 125,
      bigBagPrice: 205,
      status: 'OPEN',
    } as Grn;
    const mirchi = {
      id: 'cmd-mirchi',
      name: 'Mirchi',
      isHamaliApplicable: true,
      hamaliRate: 10,
      rates: [
        { id: 'r-s', commodityId: 'cmd-mirchi', rentType: 'Seasonal', smallRate: 125, bigRate: 205, isActive: true },
        { id: 'r-m', commodityId: 'cmd-mirchi', rentType: 'Monthly', smallRate: 30, bigRate: 40, isActive: true },
      ],
    } as Commodity;

    it('resolves CommodityRate Hybrid prefill without leaking S/B bigBagPrice', () => {
      expect(resolveSortingHybridPrefill(baseGrn, mirchi)).toEqual({
        bagPrice: 125,
        seasonalBagPrice: 125,
        monthlyBagPrice: 30,
      });
    });

    it('rejects missing applicable Hybrid rates when requireHybridRates is enabled', () => {
      expect(validateApplicableHybridRates({ rentType: 'Seasonal', seasonalRate: 0 })).toContain('per-bag rate');
      expect(
        validateSortConfirmation(
          { confirmedBagType: 'Hybrid', confirmedBags: 50 },
          'S/B',
          50,
          false,
          { rentType: 'Seasonal', inwardDate: baseGrn.date, requireHybridRates: true },
        ),
      ).toContain('per-bag rate');
      expect(
        validateRepackOperation({
          resultingBagType: 'Hybrid',
          destinationChamber: 'CH-02',
          repackedQuantity: 50,
          rentType: 'Seasonal',
          inwardDate: baseGrn.date,
          requireHybridRates: true,
          remarks: 'Repacking hybrid',
        }),
      ).toContain('per-bag rate');
    });

    it('returns ₹0 estimated historical dues for active current subscription lots', () => {
      expect(
        estimateSortHistoricalDues({
          grn: baseGrn,
          commodity: mirchi,
          isHybrid: false,
          smallBags: 30,
          bigBags: 20,
        }),
      ).toBe(0);
    });
  });
});
