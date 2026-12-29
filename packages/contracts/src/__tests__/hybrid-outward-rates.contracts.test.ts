import { describe, expect, it } from 'vitest';
import {
  hybridSubscriptions,
  resolveOutwardHybridAgreement,
  validateOutwardHybridRates,
} from '../index.js';

describe('Manual outward Hybrid rate contracts', () => {
  const seasonalMultiYearGrn = {
    date: '2024-01-01',
    rentType: 'Seasonal' as const,
    bagType: 'S/B',
    hamaliRate: 25,
  };

  it('does not cross-fill Seasonal and Monthly rates in resolveOutwardHybridAgreement or hybridSubscriptions.prices', () => {
    const seasonalOnly = resolveOutwardHybridAgreement(seasonalMultiYearGrn, { seasonalBagPrice: 100 });
    expect(seasonalOnly).toEqual({ seasonalRate: 100, monthlyRate: null, flatRate: null });
    const planS = hybridSubscriptions(seasonalMultiYearGrn, '2026-12-29', seasonalOnly);
    expect(planS.prices.seasonalBagPrice).toBe(100);
    expect(planS.prices.monthlyBagPrice).toBeUndefined();

    const monthlyOnly = resolveOutwardHybridAgreement(seasonalMultiYearGrn, { monthlyBagPrice: 30 });
    expect(monthlyOnly).toEqual({ seasonalRate: null, monthlyRate: 30, flatRate: null });
    const planM = hybridSubscriptions(seasonalMultiYearGrn, '2026-01-15', monthlyOnly);
    expect(planM.prices.monthlyBagPrice).toBe(30);
    expect(planM.prices.seasonalBagPrice).toBeUndefined();
  });

  it('distinguishes untouched (undefined) from explicitly cleared (null) stored rates', () => {
    const storedGrn = {
      date: '2024-01-01',
      rentType: 'Seasonal' as const,
      bagType: 'Hybrid',
      bagPrice: 100,
      smallBagPrice: 100,
      bigBagPrice: 30,
      hamaliRate: 25,
    };
    expect(resolveOutwardHybridAgreement(storedGrn, {}, { respectExplicitClear: true })).toEqual({
      seasonalRate: 100,
      monthlyRate: 30,
      flatRate: 100,
    });
    expect(resolveOutwardHybridAgreement(storedGrn, { seasonalBagPrice: null }, { respectExplicitClear: true })).toEqual({
      seasonalRate: null,
      monthlyRate: 30,
      flatRate: null,
    });
  });

  it('validates each visible Hybrid rate independently against Hamali', () => {
    expect(validateOutwardHybridRates({
      showSeasonalRate: true,
      showMonthlyRate: true,
      seasonalBagPrice: 100,
      monthlyBagPrice: 20,
      hamaliRate: 25,
    })).toEqual({
      monthlyBagPrice: 'Monthly rate (₹20/bag) must exceed the Hamali rate of ₹25/bag',
    });
  });
});
