import { describe, expect, it } from 'vitest';
import {
  calculateMultiRateMonthlyRent,
  calculateOutwardSeasonalBreakdown,
  commodityRateSchema,
  resolveCalendarPeriodRates, resolveCommodityRateAtDate, subscriptionRateGap, resolvePhysicalOutward, physicalHamaliRate, resolveRunningStorageRates, hybridSubscriptions,
  resolveMonthlyCycleBoundaryDates,
  resolveSeasonalRenewalPeriodRates,
} from '../index.js';

describe('commodity rate versioning and renewal boundary resolution', () => {
  it('accepts the agreed side only for a matching single-size intake and requires a renewal price', () => {
    const grn = { date: '2026-04-10', rentType: 'Monthly' as const, bagType: 'S', smallBagPrice: 13 };
    expect(subscriptionRateGap(grn, grn.date, {})).toBeUndefined();
    expect(subscriptionRateGap({ ...grn, bagType: 'S/B' }, grn.date, {})).toContain(grn.date);
    expect(subscriptionRateGap({ ...grn, bagType: 'B' }, grn.date, {})).toContain(grn.date);
    expect(subscriptionRateGap(grn, '2026-05-11', {})).toContain('2026-05-10');
  });

  it('freezes net rent until renewal and applies the physical withdrawal rate once', () => {
    const doc = { smallRate: 120, bigRate: 130, effectiveFrom: '2026-04-15', hamaliSnapshot: 8,
      rateHistory: [{ smallRate: 100, bigRate: 110, effectiveFrom: '2026-04-01', effectiveTo: '2026-04-15', hamaliRate: 5 }] };
    const grn = { date: '2026-04-10', hamaliRate: 5, activeHamaliRate: 8, rentType: 'Monthly' as const };
    expect(resolveRunningStorageRates(grn, '2026-05-09', doc)?.small).toBe(95);
    expect(resolveRunningStorageRates(grn, '2026-05-10', doc)?.small).toBe(112);
    expect(physicalHamaliRate('2026-04-14', 8, [doc])).toBe(5);
    expect(physicalHamaliRate('2026-04-15', 8, [doc])).toBe(8);
    const bill = { gross: 3000, subscriptionHamali: 5, configuredHamali: 8, bags: 30 };
    expect(resolvePhysicalOutward(bill)).toEqual({ rate: 8, netStorageRent: 2850, hamaliAmount: 240, totalAmount: 3090 });
    expect(resolvePhysicalOutward({ ...bill, configuredHamali: 0 }).totalAmount).toBe(2850);
    expect(resolvePhysicalOutward({ ...bill, gross: 2850, settled: true }).totalAmount).toBe(2850);
    const hybridGrn = { date: '2026-02-15', rentType: 'Seasonal' as const, bagType: 'Hybrid', bagPrice: 25, hamaliRate: 5 };
    expect(hybridSubscriptions(hybridGrn, '2026-03-10').net).toBeNull();
    const hybrid = hybridSubscriptions({ ...hybridGrn, hybridRenewals: [
      { start: '2026-03-01', rate: 120, hamaliRate: 8, confirmedAt: new Date(), confirmedBy: 'operator' },
    ] }, '2026-03-10');
    expect(hybrid.active?.net).toBe(112);
    expect(hybrid.net).toBe(132);
  });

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

  it('keeps February storage after a mid-month revision and applies new labour only to repacked bags', () => {
    const monthlyRateDoc = {
      smallRate: 20, bigRate: 25, hamaliSnapshot: 8, effectiveFrom: '2026-02-15',
      rateHistory: [{ version: 1, smallRate: 13, bigRate: 18, hamaliRate: 5, effectiveFrom: '2026-02-01' }],
    };
    const input = {
      grn: { date: '2026-01-20', hamaliRate: 4 }, inwardDate: '2026-02-18', deliveryDate: '2026-02-24',
      monthlyRateDoc, fallbackMonthlyRates: { small: 20, big: 25 }, isHamaliApplicable: true,
    };
    expect(resolveCalendarPeriodRates({ ...input, dispatchHamali: 4 }).FEBRUARY_2026).toEqual({ small: 12, big: 17 });
    expect(resolveCalendarPeriodRates({ ...input, dispatchHamali: 8 }).FEBRUARY_2026).toEqual({ small: 16, big: 21 });
    expect(resolveCalendarPeriodRates({ ...input, dispatchHamali: 8, hamaliAlreadySettled: true }).FEBRUARY_2026)
      .toEqual({ small: 8, big: 13 });
  });

  it('preserves the first agreed inclusive price even when historical labour exceeds it', () => {
    expect(resolveCalendarPeriodRates({
      grn: { date: '2026-04-10', bagPrice: 10, hamaliRate: 25 }, dispatchHamali: 25,
      inwardDate: '2026-04-10', deliveryDate: '2026-05-05', fallbackMonthlyRates: { small: 15, big: 20 },
    }).SEASON_2026).toEqual({ small: 10, big: 10 });
  });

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

  it('rejects prices before history begins and inside gaps', () => {
    const singleVersion = {
      smallRate: 120,
      bigRate: 160,
      hamaliSnapshot: 20,
      effectiveFrom: new Date('2026-12-05T00:00:00Z'),
      rateHistory: [],
    };
    expect(resolveCommodityRateAtDate(singleVersion, '2025-03-01')).toBeNull();
    expect(resolveCommodityRateAtDate(sampleRateDoc, '2026-03-31')).toBeNull();
    expect(resolveCommodityRateAtDate({ ...sampleRateDoc, rateHistory: [sampleRateDoc.rateHistory[0]] }, '2027-02-01')).toBeNull();
    expect(resolveCommodityRateAtDate(singleVersion, '2026-12-05')?.smallRate).toBe(120);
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

  it('normalizes legacy null optional dates to undefined instead of 1970-01-01 and sorts history by effectiveFrom', () => {
    const parsed = commodityRateSchema.parse({
      id: 'crt-1',
      commodityId: 'cmd-1',
      rentType: 'Seasonal',
      smallRate: 135,
      bigRate: 225,
      isActive: true,
      hamaliSnapshot: null,
      effectiveFrom: null,
      createdAt: null,
      updatedAt: null,
    });
    expect(parsed.effectiveFrom).toBeUndefined();
    expect(parsed.createdAt).toBeUndefined();
    expect(parsed.updatedAt).toBeUndefined();

    // Even when a higher version number carries an earlier chronological interval, lookup picks chronologically
    const outOfOrderHistory = {
      smallRate: 135,
      bigRate: 225,
      hamaliSnapshot: 25,
      effectiveFrom: new Date('2026-03-01T00:00:00Z'),
      rateHistory: [
        {
          version: 1,
          smallRate: 120,
          bigRate: 200,
          hamaliRate: 20,
          effectiveFrom: new Date('2025-03-01T00:00:00Z'),
          effectiveTo: new Date('2026-03-01T00:00:00Z'),
        },
        {
          version: 2,
          smallRate: 110,
          bigRate: 180,
          hamaliRate: 15,
          effectiveFrom: new Date('2024-03-01T00:00:00Z'),
          effectiveTo: new Date('2025-03-01T00:00:00Z'),
        },
      ],
    };
    expect(resolveCommodityRateAtDate(outOfOrderHistory, '2024-06-01')?.smallRate).toBe(110);
    expect(resolveCommodityRateAtDate(outOfOrderHistory, '2025-06-01')?.smallRate).toBe(120);
    expect(resolveCommodityRateAtDate(outOfOrderHistory, '2026-06-01')?.smallRate).toBe(135);
  });
});
