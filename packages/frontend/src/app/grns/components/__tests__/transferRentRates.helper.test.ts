import { describe, expect, it } from 'vitest';
import type { CommodityRate } from '@cold-storage/contracts';
import { resolveInitialHybridTransferRates, resolveTransferRates } from '../transferRentRates.helper';

describe('resolveTransferRates', () => {
  it('preserves agreed rates on GRN', () => {
    const res = resolveTransferRates({
      rentType: 'Seasonal',
      smallBagPrice: 20,
      bigBagPrice: 30,
      bagPrice: null,
    });
    expect(res.seasonalRates).toEqual({ small: 20, big: 30 });
    expect(res.monthlyRates).toEqual({ small: 20, big: 30 });
  });

  it('uses commodity active Seasonal and Monthly rates when GRN has no agreed rates', () => {
    const rates: CommodityRate[] = [
      {
        id: 'crt-1',
        commodityId: 'cmd-1',
        rentType: 'Seasonal',
        smallRate: 14,
        bigRate: 18,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'crt-2',
        commodityId: 'cmd-1',
        rentType: 'Monthly',
        smallRate: 5,
        bigRate: 7,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const res = resolveTransferRates(
      {
        rentType: 'Seasonal',
        smallBagPrice: null,
        bigBagPrice: null,
        bagPrice: null,
      },
      { rates },
    );

    // Root-cause fix verification: Must NOT fall back to 10/15!
    expect(res.seasonalRates).toEqual({ small: 14, big: 18 });
    expect(res.monthlyRates).toEqual({ small: 5, big: 7 });
  });

  it('uses commodity monthly rate for extensions even when GRN has agreed seasonal rate', () => {
    const rates: CommodityRate[] = [
      {
        id: 'crt-2',
        commodityId: 'cmd-1',
        rentType: 'Monthly',
        smallRate: 6,
        bigRate: 9,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const res = resolveTransferRates(
      {
        rentType: 'Seasonal',
        smallBagPrice: 16,
        bigBagPrice: 22,
        bagPrice: null,
      },
      { rates },
    );

    expect(res.seasonalRates).toEqual({ small: 16, big: 22 });
    expect(res.monthlyRates).toEqual({ small: 6, big: 9 });
  });

  it('ignores inactive commodity rates', () => {
    const rates: CommodityRate[] = [
      {
        id: 'crt-inactive',
        commodityId: 'cmd-1',
        rentType: 'Seasonal',
        smallRate: 99,
        bigRate: 99,
        isActive: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const res = resolveTransferRates(
      {
        rentType: 'Seasonal',
        smallBagPrice: null,
        bigBagPrice: null,
        bagPrice: null,
      },
      { rates },
    );

    // Falls back to canonical 10/15 because commodity rate is inactive
    expect(res.seasonalRates).toEqual({ small: 10, big: 15 });
  });

  it('falls back to canonical reference rates when no agreed rates and no commodity rates exist', () => {
    const res = resolveTransferRates({
      rentType: 'Seasonal',
      smallBagPrice: null,
      bigBagPrice: null,
      bagPrice: null,
    });
    expect(res.seasonalRates).toEqual({ small: 10, big: 15 });
    expect(res.monthlyRates).toEqual({ small: 10, big: 15 });
  });
});

describe('resolveInitialHybridTransferRates', () => {
  it('returns empty rate strings for S/B lots even if GRN or commodity rates exist', () => {
    const res = resolveInitialHybridTransferRates(
      {
        bagType: 'S/B',
        rentType: 'Seasonal',
        bagPrice: null,
        smallBagPrice: 120,
        bigBagPrice: 180,
      },
      {
        rates: [
          {
            id: 'crt-1',
            commodityId: 'cmd-1',
            rentType: 'Seasonal',
            smallRate: 110,
            bigRate: 170,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      },
    );
    expect(res).toEqual({ bagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '' });
  });

  it('pre-populates Hybrid rates from stored GRN bagPrice and commodity monthly extension rate', () => {
    const res = resolveInitialHybridTransferRates(
      {
        bagType: 'Hybrid',
        rentType: 'Seasonal',
        bagPrice: 125,
        smallBagPrice: null,
        bigBagPrice: null,
      },
      {
        rates: [
          {
            id: 'crt-m',
            commodityId: 'cmd-1',
            rentType: 'Monthly',
            smallRate: 18,
            bigRate: 25,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      },
    );
    expect(res).toEqual({ bagPrice: 125, seasonalBagPrice: 125, monthlyBagPrice: 18 });
  });

  it('pre-populates stored smallBagPrice and bigBagPrice for Hybrid GRNs updated by prior transfer', () => {
    const res = resolveInitialHybridTransferRates({
      bagType: 'Hybrid',
      rentType: 'Seasonal',
      bagPrice: 140,
      smallBagPrice: 145,
      bigBagPrice: 22,
    });
    expect(res).toEqual({ bagPrice: 140, seasonalBagPrice: 145, monthlyBagPrice: 22 });
  });

  it('maps stored bagPrice into monthlyBagPrice for Monthly Hybrid GRNs', () => {
    const res = resolveInitialHybridTransferRates({
      bagType: 'Hybrid',
      rentType: 'Monthly',
      bagPrice: 20,
      smallBagPrice: null,
      bigBagPrice: null,
    });
    expect(res).toEqual({ bagPrice: 20, seasonalBagPrice: 20, monthlyBagPrice: 20 });
  });

  it('uses active commodity rates when Hybrid GRN has no stored rates and never invents canonical 10/15', () => {
    const withCommodity = resolveInitialHybridTransferRates(
      {
        bagType: 'Hybrid',
        rentType: 'Seasonal',
        bagPrice: null,
        smallBagPrice: null,
        bigBagPrice: null,
      },
      {
        rates: [
          {
            id: 'crt-s',
            commodityId: 'cmd-1',
            rentType: 'Seasonal',
            smallRate: 130,
            bigRate: 200,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      },
    );
    expect(withCommodity).toEqual({ bagPrice: 130, seasonalBagPrice: 130, monthlyBagPrice: '' });

    const withoutRates = resolveInitialHybridTransferRates({
      bagType: 'Hybrid',
      rentType: 'Seasonal',
      bagPrice: null,
      smallBagPrice: null,
      bigBagPrice: null,
    });
    expect(withoutRates).toEqual({ bagPrice: '', seasonalBagPrice: '', monthlyBagPrice: '' });
  });
});

