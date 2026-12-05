import { describe, expect, it } from 'vitest';
import type { CommodityRate, RentSummaryDto } from '@cold-storage/contracts';
import {
  buildRentCalculationRows,
  resolveBillingHamaliRate,
  resolveBillingOutwardRates,
  selectBillingCommodityRates,
} from '../rentBillingCharges.helper';

function makeMockAccount(overrides: Partial<RentSummaryDto> = {}): RentSummaryDto {
  return {
    grnId: 'grn-1',
    grnNumber: '0007',
    facilityId: 'fac-1',
    customerId: 'cust-1',
    customerName: 'Kalyan',
    commodityId: 'cmd-1',
    commodityName: 'Mirchi',
    chamber: 'CH-1',
    inwardDate: new Date('2026-03-01'),
    totalBags: 140,
    bagType: 'S+B',
    smallBags: 70,
    bigBags: 70,
    deliveredBags: 90,
    remainingBags: 50,
    bagPrice: null,
    smallBagPrice: null,
    bigBagPrice: null,
    totalBagsWeight: null,
    rentType: 'Seasonal',
    rentAmount: 15250,
    outwardRentCharges: 15250,
    hamaliShare: 0,
    rentMonths: null,
    totalPaid: 0,
    remainingBalance: 15250,
    paymentStatus: 'Not Settled',
    rentState: 'UNBILLED',
    verificationReason: null,
    payments: [],
    extensions: [],
    totalDue: 15250,
    remarks: null,
    ...overrides,
  };
}

describe('rentBillingCharges.helper', () => {
  describe('resolveBillingOutwardRates', () => {
    it('uses custom per-GRN prices when present', () => {
      const account = makeMockAccount({ smallBagPrice: 130, bigBagPrice: 215 });
      const rates = resolveBillingOutwardRates(account, { smallRate: 125, bigRate: 205 });
      expect(rates).toEqual({ small: 130, big: 215 });
    });

    it('falls back to active commodity controller rate when GRN has no custom price', () => {
      const account = makeMockAccount({ smallBagPrice: null, bigBagPrice: null });
      const rates = resolveBillingOutwardRates(account, { smallRate: 125, bigRate: 205 });
      expect(rates).toEqual({ small: 125, big: 205 });
    });

    it('falls back to canonical rates when no custom price or active rate exists', () => {
      const account = makeMockAccount({ smallBagPrice: null, bigBagPrice: null });
      const rates = resolveBillingOutwardRates(account, null);
      expect(rates).toEqual({ small: 10, big: 15 });
    });
  });

  describe('resolveBillingHamaliRate', () => {
    it('uses commodity hamaliRate when account has no hamaliShare', () => {
      const account = makeMockAccount({ totalBags: 100, hamaliShare: undefined });
      expect(resolveBillingHamaliRate(account, { hamaliRate: 25 })).toBe(25);
    });

    it('derives hamali rate from account hamaliShare / totalBags', () => {
      const account = makeMockAccount({ totalBags: 100, hamaliShare: 2500 });
      expect(resolveBillingHamaliRate(account, null)).toBe(25);
    });

    it('preserves historical zero hamali snapshot when hamaliShare is 0', () => {
      const account = makeMockAccount({ totalBags: 100, hamaliShare: 0 });
      expect(resolveBillingHamaliRate(account, { hamaliRate: 25 })).toBeUndefined();
    });

    it('prioritizes configured commodity hamaliRate over fractional ratio when stock was merged', () => {
      // e.g. 50 hamaliShare but totalBags changed to 8 after a merge: must use 25, not 6.25
      const account = makeMockAccount({ totalBags: 8, hamaliShare: 50 });
      expect(resolveBillingHamaliRate(account, { hamaliRate: 25 })).toBe(25);
    });

    it('returns undefined when neither is configured', () => {
      const account = makeMockAccount({ totalBags: 100, hamaliShare: 0 });
      expect(resolveBillingHamaliRate(account, null)).toBeUndefined();
    });

    it('prioritizes persisted inward GRN hamaliRate over updated commodity rate changes and post-transfer snapshots', () => {
      const account = makeMockAccount({ totalBags: 15, hamaliShare: 300 });
      expect(resolveBillingHamaliRate(account, { hamaliRate: 25 }, 20)).toBe(20);
      expect(resolveBillingHamaliRate(account, { hamaliRate: 40 }, 20)).toBe(20);
    });

    it('derives genesis hamaliRate on merged lots when commodity rate changed and GRN rate is absent', () => {
      const mergedAccount = makeMockAccount({
        totalBags: 8,
        hamaliShare: 50,
        mergedConsignment: {
          isMergedTarget: true,
          totalMergedAddedBags: 6,
          totalCarriedRent: 0,
          totalSeparateSourceRent: 0,
          sources: [],
          genesisBags: 2,
        },
      });
      expect(resolveBillingHamaliRate(mergedAccount, { hamaliRate: 35 }, null)).toBe(25);
    });

    it('preserves zero-hamali state after repacking even when GRN still stores original hamaliRate', () => {
      const repackedAccount = makeMockAccount({ totalBags: 10, hamaliShare: 0 });
      expect(resolveBillingHamaliRate(repackedAccount, { hamaliRate: 25 }, 20)).toBeUndefined();
    });
  });

  describe('buildRentCalculationRows', () => {
    it('returns empty array when outward assessed', () => {
      const account = makeMockAccount();
      const rows = buildRentCalculationRows({
        account,
        originSeason: 2026,
        effectiveStorageAmount: 15250,
        hamaliDue: 0,
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe('storage-rent');
    });

    it('formats hamali charges row as bags x rate when hamaliDue is present', () => {
      const account = {
        ...makeMockAccount(),
        totalBags: 50,
      };
      const rows = buildRentCalculationRows({
        account,
        originSeason: 2026,
        effectiveStorageAmount: 15250,
        hamaliDue: 1250,
        hamaliRate: 25,
      });
      const hamaliRow = rows.find((r) => r.id === 'hamali-charges');
      expect(hamaliRow).toBeDefined();
      expect(hamaliRow?.dates).toBe('Hamali Charges');
      expect(hamaliRow?.details).toBe('50 bags × ₹25.00 / bag');
      expect(hamaliRow?.amount).toBe(1250);
    });

    it('ensures itemized calculation rows sum equals storage rent plus hamali', () => {
      const account = {
        ...makeMockAccount(),
        totalBags: 50,
      };
      const rows = buildRentCalculationRows({
        account,
        originSeason: 2026,
        effectiveStorageAmount: 15250,
        hamaliDue: 1250,
        hamaliRate: 25,
      });
      const totalFromRows = rows.reduce((sum, r) => sum + r.amount, 0);
      expect(totalFromRows).toBe(16500);
    });

    it('correctly calculates obligation bags for hamali row when total bags changed after merge (e.g. GRN 5000)', () => {
      // 8 total bags in stock, but inward hamali was 2 bags @ ₹25 = ₹50
      const account = {
        ...makeMockAccount(),
        totalBags: 8,
      };
      const rows = buildRentCalculationRows({
        account,
        originSeason: 2026,
        effectiveStorageAmount: 0,
        hamaliDue: 50,
        hamaliRate: 25,
      });
      const hamaliRow = rows.find((r) => r.id === 'hamali-charges');
      expect(hamaliRow).toBeDefined();
      expect(hamaliRow?.details).toBe('2 bags × ₹25.00 / bag');
      expect(hamaliRow?.amount).toBe(50);
    });
  });

  describe('selectBillingCommodityRates', () => {
    const seasonalRate = {
      id: 'rate-s',
      rentType: 'Seasonal',
      isActive: true,
      smallRate: 120,
      bigRate: 200,
    } as CommodityRate;
    const monthlyRate = {
      id: 'rate-m',
      rentType: 'Monthly',
      isActive: true,
      smallRate: 20,
      bigRate: 30,
    } as CommodityRate;

    it('selects matching active rate for Seasonal and preserves monthly rate', () => {
      const result = selectBillingCommodityRates([monthlyRate, seasonalRate], 'Seasonal');
      expect(result.activeCommodityRate?.id).toBe('rate-s');
      expect(result.monthlyCommodityRate?.id).toBe('rate-m');
    });

    it('falls back to activeCommodityRate when no active Monthly rate exists', () => {
      const result = selectBillingCommodityRates([seasonalRate], 'Seasonal');
      expect(result.activeCommodityRate?.id).toBe('rate-s');
      expect(result.monthlyCommodityRate?.id).toBe('rate-s');
    });

    it('returns nulls when commodityRates is empty', () => {
      expect(selectBillingCommodityRates([], 'Monthly')).toEqual({
        activeCommodityRate: null,
        monthlyCommodityRate: null,
      });
    });
  });
});

