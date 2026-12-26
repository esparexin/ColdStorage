import { describe, expect, it } from 'vitest';
import type { CommodityRate, Grn, GrnInventorySummary } from '@cold-storage/contracts';
import { deriveCreateDeliveryFormState } from '../deliveryFormDerived.helper';

const baseSummary: GrnInventorySummary = {
  facilityId: 'fac-1',
  grnId: 'grn-1',
  grnNumber: '0001',
  totalBags: 10,
  chamber: 'CH-01',
  availableSmallBags: 10,
  availableBigBags: 0,
};

describe('deliveryFormDerived boundary rate parity', () => {
  it('matches backend boundary Seasonal renewal breakdown (S1 net 800 + Jan 100 + Feb 150 + S2 net 950 + dispatch 150 = 2150)', () => {
    const seasonalDoc: CommodityRate = {
      id: 'crt-s',
      commodityId: 'cmd-1',
      rentType: 'Seasonal',
      smallRate: 90,
      bigRate: 140,
      hamaliSnapshot: 15,
      isActive: true,
      effectiveFrom: new Date('2027-05-01T00:00:00Z'),
      rateHistory: [
        { version: 1, smallRate: 100, bigRate: 150, hamaliRate: 20, effectiveFrom: new Date('2026-04-01T00:00:00Z'), effectiveTo: new Date('2027-02-01T00:00:00Z') },
        { version: 2, smallRate: 120, bigRate: 170, hamaliRate: 25, effectiveFrom: new Date('2027-02-01T00:00:00Z'), effectiveTo: new Date('2027-05-01T00:00:00Z') },
      ],
    };
    const monthlyDoc: CommodityRate = {
      id: 'crt-m',
      commodityId: 'cmd-1',
      rentType: 'Monthly',
      smallRate: 25,
      bigRate: 40,
      isActive: true,
      effectiveFrom: new Date('2027-05-01T00:00:00Z'),
      rateHistory: [
        { version: 1, smallRate: 30, bigRate: 45, effectiveFrom: new Date('2026-04-01T00:00:00Z'), effectiveTo: new Date('2027-02-01T00:00:00Z') },
        { version: 2, smallRate: 40, bigRate: 55, effectiveFrom: new Date('2027-02-01T00:00:00Z'), effectiveTo: new Date('2027-05-01T00:00:00Z') },
      ],
    };

    const grn = {
      id: 'grn-1',
      grnNumber: '0001',
      date: new Date('2026-04-01T00:00:00Z'),
      commodityId: 'cmd-1',
      rentType: 'Seasonal',
      bagType: 'S/B',
      bags: 10,
      smallBags: 10,
      bigBags: 0,
      smallBagPrice: 100,
      bigBagPrice: 150,
      hamaliRate: 20,
      rentAmount: 1000,
      isCompositionVerified: true,
    } as Grn;

    const derived = deriveCreateDeliveryFormState({
      selectedGrn: grn,
      grnSummary: baseSummary,
      createDate: '2027-06-01',
      bagCategory: 'S/B',
      manualBagPrice: '',
      seasonalBagPrice: '',
      monthlyBagPrice: '',
      withdrawal: { availableSmall: 10, availableBig: 0, smallBags: 10, bigBags: 0, quantity: '' },
      createVehicleNumber: 'AP09AB1234',
      createGpNumber: 'GP-001',
      createDriverName: 'Driver',
      submitting: false,
      hamaliRate: 20,
      currentCommodityHamaliRate: 15,
      seasonalCommodityRates: { small: 90, big: 140 },
      monthlyCommodityRates: { small: 25, big: 40 },
      commodityRateDocs: { seasonal: seasonalDoc, monthly: monthlyDoc },
      excludePeriodKeys: [],
    });

    // 1000 (S1 inclusive) + 10*(30-20)=100 (Jan) + 10*(40-25)=150 (Feb) + 10*(120-25)=950 (S2) = 2200
    expect(derived.outwardRent).toBe(2150);
  });

  it('matches backend boundary Monthly multi-cycle rent (525 + 375 + 375 + 150 = 1425)', () => {
    const monthlyDoc: CommodityRate = {
      id: 'crt-m',
      commodityId: 'cmd-1',
      rentType: 'Monthly',
      smallRate: 25,
      bigRate: 40,
      isActive: true,
      effectiveFrom: new Date('2026-06-15T00:00:00Z'),
      rateHistory: [
        { version: 1, smallRate: 30, bigRate: 45, effectiveFrom: new Date('2026-04-01T00:00:00Z'), effectiveTo: new Date('2026-05-01T00:00:00Z') },
        { version: 2, smallRate: 40, bigRate: 55, effectiveFrom: new Date('2026-05-01T00:00:00Z'), effectiveTo: new Date('2026-06-15T00:00:00Z') },
      ],
    };

    const grn = {
      id: 'grn-m',
      grnNumber: '0002',
      date: new Date('2026-04-01T00:00:00Z'),
      commodityId: 'cmd-1',
      rentType: 'Monthly',
      bagType: 'S+B',
      bags: 15,
      smallBags: 10,
      bigBags: 5,
      smallBagPrice: 30,
      bigBagPrice: 45,
      hamaliRate: 20,
      rentAmount: 525,
      isCompositionVerified: true,
    } as Grn;

    const derived = deriveCreateDeliveryFormState({
      selectedGrn: grn,
      grnSummary: { ...baseSummary, grnId: 'grn-m', grnNumber: '0002', totalBags: 15, availableSmallBags: 10, availableBigBags: 5 },
      createDate: '2026-07-05',
      bagCategory: 'S/B',
      manualBagPrice: '',
      seasonalBagPrice: '',
      monthlyBagPrice: '',
      withdrawal: { availableSmall: 10, availableBig: 5, smallBags: 10, bigBags: 5, quantity: '' },
      createVehicleNumber: 'AP09AB1234',
      createGpNumber: 'GP-002',
      createDriverName: 'Driver',
      submitting: false,
      hamaliRate: 20,
      seasonalCommodityRates: null,
      monthlyCommodityRates: { small: 25, big: 40 },
      commodityRateDocs: { seasonal: null, monthly: monthlyDoc },
      excludePeriodKeys: [],
    });

    // Apr (525 inclusive) + May (20/35 net=375) + Jun (20/35 net=375) + Jul (5/20 net=150) = 1425
    expect(derived.outwardRent).toBe(1425);
  });
});
