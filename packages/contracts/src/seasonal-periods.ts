import { SEASON_START_MONTH_INDEX, type ExtensionPeriod } from './rent-extension.js';
import { deriveNetStorageRate, resolveInclusiveBillingBreakdown } from './hamali.js';
import { shouldEvaluateSeasonalBreakdown } from './outward-seasonal-transition.js';
import { toKolkataDateParts } from './date-kolkata.js';
export { shouldEvaluateSeasonalBreakdown };

export interface SeasonalElapsedPeriod {
  key: string;
  label: string;
  period: ExtensionPeriod;
  seasonYear: number;
  calendarYear: number;
}

export interface OutwardPeriodRentBreakdown {
  periodKey: string;
  label: string;
  periodType: ExtensionPeriod;
  smallBags: number;
  bigBags: number;
  smallRate: number;
  bigRate: number;
  amount: number;
}

/**
 * Derives the completed and active seasonal/extension billing periods between
 * Inward Date and Outward Delivery Date according to Option A (Standard Seasonal Rule).
 *
 * Rules:
 * - March-December inward: First season covers through Dec 31 of seasonYear.
 * - January extension: January of subsequent year at Monthly rate.
 * - February extension: February of subsequent year at Monthly rate.
 * - Renewal season: Crossing March 1 triggers full season renewal charge.
 */
export function resolveSeasonalElapsedPeriods(
  inwardDate: Date | string,
  deliveryDate: Date | string,
): SeasonalElapsedPeriod[] {
  const inParts = toKolkataDateParts(inwardDate);
  const delParts = toKolkataDateParts(deliveryDate);
  if (!inParts || !delParts) return [];
  if (delParts.ymd < inParts.ymd) return [];

  const periods: SeasonalElapsedPeriod[] = [];
  const inYear = inParts.year;
  const inMonth = inParts.month;

  let currentSeasonYear = inMonth >= SEASON_START_MONTH_INDEX ? inYear : inYear - 1;

  if (inMonth === 0) {
    periods.push({
      key: `JANUARY_${inYear}`,
      label: `January ${inYear}`,
      period: 'JANUARY',
      seasonYear: currentSeasonYear,
      calendarYear: inYear,
    });
    if (delParts.ymd >= `${inYear}-02-01`) {
      periods.push({
        key: `FEBRUARY_${inYear}`,
        label: `February ${inYear}`,
        period: 'FEBRUARY',
        seasonYear: currentSeasonYear,
        calendarYear: inYear,
      });
    }
    currentSeasonYear = inYear;
    if (delParts.ymd >= `${inYear}-03-01`) {
      periods.push({
        key: `SEASON_${currentSeasonYear}`,
        label: `Season ${currentSeasonYear}`,
        period: 'SEASON',
        seasonYear: currentSeasonYear,
        calendarYear: inYear,
      });
    }
  } else if (inMonth === 1) {
    periods.push({
      key: `FEBRUARY_${inYear}`,
      label: `February ${inYear}`,
      period: 'FEBRUARY',
      seasonYear: currentSeasonYear,
      calendarYear: inYear,
    });
    currentSeasonYear = inYear;
    if (delParts.ymd >= `${inYear}-03-01`) {
      periods.push({
        key: `SEASON_${currentSeasonYear}`,
        label: `Season ${currentSeasonYear}`,
        period: 'SEASON',
        seasonYear: currentSeasonYear,
        calendarYear: inYear,
      });
    }
  } else {
    periods.push({
      key: `SEASON_${currentSeasonYear}`,
      label: `Season ${currentSeasonYear}`,
      period: 'SEASON',
      seasonYear: currentSeasonYear,
      calendarYear: currentSeasonYear,
    });
  }

  let yearCursor = currentSeasonYear;
  while (true) {
    if (delParts.ymd < `${yearCursor + 1}-01-01`) break;

    periods.push({
      key: `JANUARY_${yearCursor + 1}`,
      label: `January ${yearCursor + 1}`,
      period: 'JANUARY',
      seasonYear: yearCursor,
      calendarYear: yearCursor + 1,
    });

    if (delParts.ymd < `${yearCursor + 1}-02-01`) break;

    periods.push({
      key: `FEBRUARY_${yearCursor + 1}`,
      label: `February ${yearCursor + 1}`,
      period: 'FEBRUARY',
      seasonYear: yearCursor,
      calendarYear: yearCursor + 1,
    });

    if (delParts.ymd < `${yearCursor + 1}-03-01`) break;

    yearCursor += 1;
    periods.push({
      key: `SEASON_${yearCursor}`,
      label: `Season ${yearCursor}`,
      period: 'SEASON',
      seasonYear: yearCursor,
      calendarYear: yearCursor,
    });
  }

  return periods;
}

export interface OutwardSeasonalBreakdownInput {
  inwardDate: Date | string;
  deliveryDate: Date | string;
  smallBags: number;
  bigBags: number;
  seasonalRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  excludePeriodKeys?: string[];
  hamaliRate?: number | null;
  /** Whether seasonal/monthly rates contain the inclusive hamali component (defaults true if hamaliRate > 0). */
  isRatesInclusiveOfHamali?: boolean;
  /** True when the lot's one-time inward hamali was already generated/settled in an earlier lifecycle bill. */
  hamaliAlreadySettled?: boolean;
  /** Optional boundary-effective rates keyed by periodKey (e.g. SEASON_2027, JANUARY_2027). */
  periodRatesByKey?: Record<string, { small: number; big: number }>;
}

export interface OutwardSeasonalBreakdownResult {
  periods: OutwardPeriodRentBreakdown[];
  totalRent: number;
  storageRent: number;
  netStorageRent?: number;
  includedHamaliAmount?: number;
  hamaliAmount: number;
  totalAmount: number;
}

export function calculateOutwardSeasonalBreakdown(
  params: OutwardSeasonalBreakdownInput,
): OutwardSeasonalBreakdownResult {
  const elapsed = resolveSeasonalElapsedPeriods(params.inwardDate, params.deliveryDate);
  const periods: OutwardPeriodRentBreakdown[] = [];
  let totalRent = 0;

  const hasHamali = typeof params.hamaliRate === 'number' && Number.isFinite(params.hamaliRate) && params.hamaliRate > 0;
  const isInclusive = params.isRatesInclusiveOfHamali ?? hasHamali;
  const deductSub = isInclusive && hasHamali;
  const seasonalSmall = deductSub ? deriveNetStorageRate(params.seasonalRates.small, params.hamaliRate) : params.seasonalRates.small;
  const seasonalBig = deductSub ? deriveNetStorageRate(params.seasonalRates.big, params.hamaliRate) : params.seasonalRates.big;
  const monthlySmall = deductSub ? deriveNetStorageRate(params.monthlyRates.small, params.hamaliRate) : params.monthlyRates.small;
  const monthlyBig = deductSub ? deriveNetStorageRate(params.monthlyRates.big, params.hamaliRate) : params.monthlyRates.big;

  const originPeriodKey = elapsed[0]?.key;
  const firstEligibleKey = params.hamaliAlreadySettled ? undefined : originPeriodKey;

  for (const p of elapsed) {
    if (params.excludePeriodKeys?.includes(p.key)) continue;

    const isFirstEligible = firstEligibleKey != null && p.key === firstEligibleKey;
    const periodRate = params.periodRatesByKey?.[p.key];
    const sRate = periodRate?.small ?? (p.period === 'SEASON'
      ? (isFirstEligible ? params.seasonalRates.small : seasonalSmall)
      : (isFirstEligible ? params.monthlyRates.small : monthlySmall));
    const bRate = periodRate?.big ?? (p.period === 'SEASON'
      ? (isFirstEligible ? params.seasonalRates.big : seasonalBig)
      : (isFirstEligible ? params.monthlyRates.big : monthlyBig));
    const amount = Number((params.smallBags * sRate + params.bigBags * bRate).toFixed(2));
    totalRent += amount;

    periods.push({
      periodKey: p.key, label: p.label, periodType: p.period,
      smallBags: params.smallBags, bigBags: params.bigBags,
      smallRate: sRate, bigRate: bRate, amount,
    });
  }

  const roundedStorageRent = Number(totalRent.toFixed(2));
  const totalBags = params.smallBags + params.bigBags;
  const inwardHamaliAlreadySettled = Boolean(
    params.hamaliAlreadySettled ||
    (periods.length > 0 && originPeriodKey != null && !periods.some((p) => p.periodKey === originPeriodKey)),
  );
  const billing = resolveInclusiveBillingBreakdown({
    grossRentTotal: roundedStorageRent, bags: totalBags,
    hamaliRate: hasHamali ? params.hamaliRate : 0,
    hasBilledStoragePeriod: periods.length > 0,
    isRatesInclusiveOfHamali: isInclusive, inwardHamaliAlreadySettled,
  });

  return {
    periods, totalRent: roundedStorageRent, storageRent: roundedStorageRent,
    netStorageRent: billing.netStorageRent,
    includedHamaliAmount: billing.additionalHamaliAmount === 0 ? billing.inwardHamaliAmount : 0,
    hamaliAmount: billing.additionalHamaliAmount, totalAmount: billing.totalAmount,
  };
}

export interface HybridRateVisibility {
  showSeasonalRate: boolean;
  showMonthlyRate: boolean;
}

/** Maps a finalized rent extension to the elapsed-period key it already covers (period-dedup SSOT). */
export function extensionPeriodKey(seasonYear: number, period: ExtensionPeriod): string {
  return period === 'SEASON' ? `SEASON_${seasonYear}` : `${period}_${seasonYear + 1}`;
}

export function toExcludedPeriodKeys(extensions: Array<{ seasonYear: number; period: ExtensionPeriod }>): string[] {
  return extensions.map((e) => extensionPeriodKey(e.seasonYear, e.period));
}

