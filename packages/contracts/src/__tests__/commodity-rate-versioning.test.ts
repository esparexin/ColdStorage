import { describe, expect, it } from 'vitest';
import {
  calculateMultiRateMonthlyRent,
  calculateOutwardSeasonalBreakdown,
  resolveCommodityRateAtDate,
  resolveMonthlyCycleBoundaryDates,
  resolveSeasonalRenewalPeriodRates,
} from '../index.js';

describe('commodity rate versioning and renewal boundary resolution', () => {
  const sampleRateDoc = {
    smallRate: 90,
    bigRate: 140,
    hamaliSnapshot: 15,
    effectiveFrom: new Date('2027-05-01T00:00:00Z'),
    rateHistory: [
      {
        version: 1,
        smallRate: 100,
        bigRate: 150,
        hamaliRate: 20,
        effectiveFrom: new Date('2026-04-01T00:00:00Z'),
        effectiveTo: new Date('2027-02-01T00:00:00Z'),
      },
      {
        version: 2,
        smallRate: 120,
        bigRate: 170,
        hamaliRate: 25,
        effectiveFrom: new Date('2027-02-01T00:00:00Z'),
        effectiveTo: new Date('2027-05-01T00:00:00Z'),
      },
    ],
  };

  it('picks the version effective at the boundary calendar date, ignoring later delayed edits', () => {
    expect(resolveCommodityRateAtDate(sampleRateDoc, new Date('2027-01-01T00:00:00Z'))).toEqual({
      smallRate: 100,
      bigRate: 150,
      hamaliRate: 20,
    });
    expect(resolveCommodityRateAtDate(sampleRateDoc, new Date('2027-03-01T00:00:00Z'))).toEqual({
      smallRate: 120,
      bigRate: 170,
      hamaliRate: 25,
    });
    expect(resolveCommodityRateAtDate(sampleRateDoc, new Date('2027-06-01T00:00:00Z'))).toEqual({
      smallRate: 90,
      bigRate: 140,
      hamaliRate: 15,
    });
  });

  it('preserves earliest known rate for boundaries earlier than initial timestamped history', () => {
    const singleVersion = {
      smallRate: 120,
      bigRate: 160,
      hamaliSnapshot: 20,
      effectiveFrom: new Date('2026-12-05T00:00:00Z'),
      rateHistory: [],
    };
    expect(resolveCommodityRateAtDate(singleVersion, new Date('2025-03-01T00:00:00Z'))).toEqual({
      smallRate: 120,
      bigRate: 160,
      hamaliRate: 20,
    });
  });

  it('applies boundary-effective rates on renewal SEASON and JAN/FEB (net of boundary Hamali) without disturbing initial season', () => {
    const monthlyRateDoc = {
      smallRate: 40,
      bigRate: 55,
      effectiveFrom: new Date('2027-02-01T00:00:00Z'),
      rateHistory: [
        {
          version: 1,
          smallRate: 30,
          bigRate: 45,
          effectiveFrom: new Date('2026-04-01T00:00:00Z'),
          effectiveTo: new Date('2027-02-01T00:00:00Z'),
        },
      ],
    };
    const periodRatesByKey = resolveSeasonalRenewalPeriodRates({
      elapsedPeriods: [
        { key: 'SEASON_2026', period: 'SEASON', seasonYear: 2026 },
        { key: 'JANUARY_2027', period: 'JANUARY', seasonYear: 2026 },
        { key: 'FEBRUARY_2027', period: 'FEBRUARY', seasonYear: 2026 },
        { key: 'SEASON_2027', period: 'SEASON', seasonYear: 2027 },
      ],
      firstEligibleKey: 'SEASON_2026',
      seasonalRateDoc: sampleRateDoc,
      monthlyRateDoc,
      fallbackMonthlyRates: { small: 30, big: 45 },
      commodityHamaliRate: 15,
      isHamaliApplicable: true,
      isRatesInclusiveOfHamali: true,
    });

    expect(periodRatesByKey).toEqual({
      JANUARY_2027: { small: 10, big: 25 },
      FEBRUARY_2027: { small: 15, big: 30 },
      SEASON_2027: { small: 95, big: 145 },
    });

    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: new Date('2026-04-01T00:00:00Z'),
      deliveryDate: new Date('2027-06-01T00:00:00Z'),
      smallBags: 1,
      bigBags: 0,
      seasonalRates: { small: 100, big: 150 },
      monthlyRates: { small: 30, big: 45 },
      hamaliRate: 20,
      isRatesInclusiveOfHamali: true,
      periodRatesByKey,
    });

    // 100 (S1 inclusive) + 10 (Jan net = 30 - 20) + 15 (Feb net = 40 - 25) + 95 (S2 net = 120 - 25) = 220
    expect(breakdown.totalAmount).toBe(220);
    expect(breakdown.netStorageRent).toBe(200);
    expect(breakdown.includedHamaliAmount).toBe(20);
  });

  it('computes monthly boundary dates and sums cycle-specific monthly rates', () => {
    const boundaries = resolveMonthlyCycleBoundaryDates(
      new Date('2026-04-15T00:00:00Z'),
      new Date('2026-06-20T00:00:00Z'),
    );
    expect(boundaries).toHaveLength(3);
    const total = calculateMultiRateMonthlyRent({
      bagType: 'S+B',
      smallBags: 10,
      bigBags: 5,
      totalBags: 15,
      cycleRates: [
        { smallRate: 30, bigRate: 45 },
        { smallRate: 40, bigRate: 55 },
        { smallRate: 35, bigRate: 50 },
      ],
    });
    // Cycle 0: 300+225=525; Cycle 1: 400+275=675; Cycle 2: 350+250=600 -> 1800
    expect(total).toBe(1800);
  });
});
