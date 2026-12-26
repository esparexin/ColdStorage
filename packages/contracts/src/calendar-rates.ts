import {
  resolveCommodityRateAtDate, resolveSeasonalRenewalPeriodRates, type RateForBags, type RateVersionSnapshot,
} from './commodity-rate.js';
import { toKolkataDateParts } from './date-kolkata.js';
import type { RentType } from './grn-rent.js';
import { resolveActiveGrnRateType } from './merge-periods.js';
import { resolveEffectiveGrnRentType } from './outward-seasonal-transition.js';
import { resolveInitialSubscriptionRates } from './monthly-boundary-pricing.js';
import { resolveMonthlyCycleBoundaryDates } from './pricing.js';
import { calculateHamaliAmount, deriveNetStorageRate, resolveInclusiveBillingBreakdown } from './hamali.js';
import { extensionSnapshotDate } from './rent-extension.js';
import { resolveSeasonalElapsedPeriods, type SeasonalElapsedPeriod } from './seasonal-periods.js';

interface CalendarAgreement {
  bagType?: string | null;
  date: Date | string;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  bagPrice?: number | null;
  hamaliRate?: number | null;
}

function calendarPriceDate(date: Date | string, period: SeasonalElapsedPeriod) {
  const initial = resolveSeasonalElapsedPeriods(date, date)[0]?.key === period.key;
  return { initial, boundary: initial ? date : extensionSnapshotDate(period.seasonYear, period.period) };
}

// A deferred movement rate must not replace the labour embedded in the intake agreement.
export function subscriptionHamaliBasis(grn: { hamaliRate?: number | null; activeHamaliRate?: number | null }, settled = false) {
  return (settled ? grn.activeHamaliRate : grn.hamaliRate) ?? grn.activeHamaliRate ?? grn.hamaliRate;
}

/** Net storage is fixed for the subscription, including after repacking. */
export function resolveCalendarStorageRates(
  grn: CalendarAgreement, period: SeasonalElapsedPeriod, doc: RateVersionSnapshot | null | undefined,
  inclusive = true, dispatchHamali = grn.hamaliRate,
): RateForBags | undefined {
  const { initial, boundary } = calendarPriceDate(grn.date, period);
  const version = resolveCommodityRateAtDate(doc, boundary);
  const agreed = initial && period.period === 'SEASON';
  const small = (agreed ? grn.smallBagPrice ?? grn.bagPrice : null) ?? version?.smallRate;
  const big = (agreed ? grn.bigBagPrice ?? grn.bagPrice : null) ?? version?.bigRate;
  if (small == null || big == null) return undefined;
  // An explicit GRN agreement fixes the inclusive price. Automatic pricing fixes dated net storage.
  const fixedGross = agreed && (grn.smallBagPrice != null || grn.bigBagPrice != null || grn.bagPrice != null);
  const deduction = fixedGross ? grn.hamaliRate ?? dispatchHamali : version?.hamaliRate ?? grn.hamaliRate;
  const net = (rate: number) => inclusive ? deriveNetStorageRate(rate, deduction) : rate;
  return { small: net(small), big: net(big) };
}

/** A movement cutoff can change the first payable period, never its original rate date. */
export function resolveCalendarPeriodRates(input: {
  grn: CalendarAgreement;
  inwardDate: Date | string;
  deliveryDate: Date | string;
  seasonalRateDoc?: RateVersionSnapshot | null;
  monthlyRateDoc?: RateVersionSnapshot | null;
  fallbackMonthlyRates: RateForBags;
  dispatchHamali?: number | null;
  hamaliAlreadySettled?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  isHamaliApplicable?: boolean;
}): Record<string, RateForBags> {
  const elapsedPeriods = resolveSeasonalElapsedPeriods(input.inwardDate, input.deliveryDate);
  const first = elapsedPeriods[0];
  if (!first) return {};
  const inclusive = input.isRatesInclusiveOfHamali ?? true;
  const result = resolveSeasonalRenewalPeriodRates({
    ...input, elapsedPeriods, commodityHamaliRate: input.grn.hamaliRate ?? input.dispatchHamali,
  });
  const doc = first.period === 'SEASON' ? input.seasonalRateDoc : input.monthlyRateDoc;
  const storage = resolveCalendarStorageRates(input.grn, first, doc, inclusive, input.dispatchHamali);
  if (storage) {
    const labour = inclusive && !input.hamaliAlreadySettled ? input.dispatchHamali ?? 0 : 0;
    const gross = (rate: number) => Number((rate + labour).toFixed(2));
    const agreement = first.period === 'SEASON' && calendarPriceDate(input.grn.date, first).initial && !input.hamaliAlreadySettled;
    result[first.key] = {
      small: (agreement ? input.grn.smallBagPrice ?? input.grn.bagPrice : null) ?? gross(storage.small),
      big: (agreement ? input.grn.bigBagPrice ?? input.grn.bagPrice : null) ?? gross(storage.big),
    };
  }
  return result;
}

/** Net running rates for standard bags, independent of how many completed periods were settled. */
export function resolveRunningStorageRates(
  grn: CalendarAgreement & { rentType: RentType; activeHamaliRate?: number | null },
  asOfDate: Date | string, doc?: RateVersionSnapshot | null,
): RateForBags | undefined {
  const context = { rentType: grn.rentType, inwardDate: grn.date, asOfDate };
  const dispatch = subscriptionHamaliBasis(grn);
  if (resolveEffectiveGrnRentType(context) === 'Seasonal') {
    const period = resolveSeasonalElapsedPeriods(grn.date, asOfDate).at(-1);
    return period && resolveCalendarStorageRates(grn, period, doc, true, dispatch);
  }
  const cycles = resolveMonthlyCycleBoundaryDates(grn.date, asOfDate);
  if (cycles.length > 1 && resolveActiveGrnRateType(context) === 'Monthly') {
    const pair = resolveCommodityRateAtDate(doc, cycles[cycles.length - 1]);
    if (!pair) return undefined;
    const deduction = pair.hamaliRate ?? dispatch ?? 0;
    return { small: deriveNetStorageRate(pair.smallRate, deduction), big: deriveNetStorageRate(pair.bigRate, deduction) };
  }
  const pair = resolveInitialSubscriptionRates(grn, doc, dispatch);
  return pair && { small: deriveNetStorageRate(pair.small, dispatch), big: deriveNetStorageRate(pair.big, dispatch) };
}

/** Check only unbilled periods. Never substitute today's controller for a missing historical price. */
export function subscriptionRateGap(
  grn: CalendarAgreement & { rentType: RentType; completedRentThrough?: Date | string | null },
  asOfDate: Date | string,
  docs: { seasonal?: RateVersionSnapshot | null; monthly?: RateVersionSnapshot | null },
  excluded: string[] = [],
): string | undefined {
  const agreed = grn.bagPrice != null || ((grn.bagType === 'B' || grn.smallBagPrice != null)
    && (grn.bagType === 'S' || grn.bigBagPrice != null));
  const check = (monthly: boolean, date: Date | string, initial: boolean) => {
    if (initial && agreed) return;
    const doc = monthly ? docs.monthly : docs.seasonal;
    if (resolveCommodityRateAtDate(doc, date)) return;
    return 'Missing historical ' + (monthly ? 'Monthly' : 'Seasonal') + ' rate for ' + toKolkataDateParts(date)?.ymd;
  };
  const type = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate });
  if (type === 'Seasonal') {
    const settled = grn.completedRentThrough && resolveSeasonalElapsedPeriods(grn.date, grn.completedRentThrough).at(-1);
    const periods = resolveSeasonalElapsedPeriods(grn.date, asOfDate);
    for (const p of periods.slice(settled ? Math.max(0, periods.findIndex(x => x.key === settled.key)) : 0)) {
      if (excluded.includes(p.key)) continue;
      const { initial, boundary } = calendarPriceDate(grn.date, p);
      const gap = check(p.period !== 'SEASON', boundary, initial && (p.period === 'SEASON' || grn.rentType === 'Monthly'));
      if (gap) return gap;
    }
    return;
  }
  const dates = resolveMonthlyCycleBoundaryDates(grn.date, asOfDate);
  const cutoff = grn.completedRentThrough ? resolveMonthlyCycleBoundaryDates(grn.date, grn.completedRentThrough).length - 1 : 0;
  for (const [i, date] of dates.entries()) {
    if (type === 'Seasonal_3M' && i < 3 ? i !== 0 || cutoff >= 3 : i < cutoff) continue;
    const gap = check(type === 'Monthly' || i >= 3, date, i === 0);
    if (gap) return gap;
  }
}

/** Replace only the embedded labour component, once per physical withdrawal. */
export function resolvePhysicalOutward(input: {
  gross: number; bags: number; subscriptionHamali: number; configuredHamali?: number | null;
  settled?: boolean; included?: boolean;
}) {
  const rate = input.settled ? 0 : input.configuredHamali ?? input.subscriptionHamali;
  const { netStorageRent } = resolveInclusiveBillingBreakdown({
    grossRentTotal: input.gross, bags: input.bags, hamaliRate: input.subscriptionHamali,
    hasBilledStoragePeriod: input.included ?? true, inwardHamaliAlreadySettled: input.settled,
  });
  const hamaliAmount = calculateHamaliAmount(input.bags, rate);
  const totalAmount = Number((netStorageRent + hamaliAmount).toFixed(2));
  return { rate, netStorageRent, hamaliAmount, totalAmount };
}

/** A backdated withdrawal uses the last configuration already effective that day. */
export function physicalHamaliRate(date: Date | string, configured: number | null | undefined,
  docs: Array<RateVersionSnapshot | null | undefined>) {
  const day = toKolkataDateParts(date)?.ymd;
  for (const doc of docs) {
    if (doc && day && (toKolkataDateParts(doc.effectiveFrom)?.ymd ?? '') > day) {
      const historic = resolveCommodityRateAtDate(doc, date)?.hamaliRate;
      if (historic != null) return historic;
    }
  }
  return configured;
}

export function hasCompletedStorage(input: {
  effectiveRentType: RentType; inwardDate: Date | string; movementDate: Date | string;
  completedRentThrough?: Date | string | null;
}) {
  const count = (date: Date | string) => {
    if (input.effectiveRentType === 'Seasonal') return resolveSeasonalElapsedPeriods(input.inwardDate, date).length;
    const cycles = resolveMonthlyCycleBoundaryDates(input.inwardDate, date).length;
    return input.effectiveRentType === 'Seasonal_3M' ? Math.max(1, cycles - 2) : cycles;
  };
  return count(input.movementDate) > count(input.completedRentThrough ?? input.inwardDate);
}
