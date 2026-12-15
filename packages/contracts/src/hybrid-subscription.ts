import { z } from 'zod';
import { toKolkataDateParts } from './date-kolkata.js';
import { resolveCommodityRateAtDate, type RateVersionSnapshot } from './commodity-rate.js';
import { SEASONAL_3M_RENT_MONTHS } from './grn-rent.js';
import type { Grn } from './grn.js';
import { calculateHamaliAmount, deriveNetStorageRate, hamaliRateSchema, validateSubscriptionRateAboveHamali } from './hamali.js';
import { bagPriceSchema, resolveMonthlyCycleBoundaryDates } from './pricing.js';
import { extensionSnapshotDate } from './rent-extension.js';
import { resolveSeasonalElapsedPeriods } from './seasonal-periods.js';

export const confirmHybridRateSchema = z.object({
  start: z.string().date(),
  rate: bagPriceSchema.multipleOf(0.01),
}).strict();

export function validateHybridAgreement(rate: number | null | undefined, hamali: number | null | undefined) {
  if (rate == null || !confirmHybridRateSchema.shape.rate.safeParse(rate).success) return 'Hybrid rate is required';
  if (hamali == null || !hamaliRateSchema.safeParse(hamali).success) return 'Hybrid Hamali snapshot is required';
  return validateSubscriptionRateAboveHamali(rate, hamali, 'Hybrid rate');
}

const renewal = confirmHybridRateSchema.extend({
  hamaliRate: hamaliRateSchema,
  confirmedBy: z.string().trim().min(1),
  confirmedAt: z.union([z.date(), z.string().datetime({ offset: true }).pipe(z.coerce.date())]),
}).superRefine(({ rate, hamaliRate }, ctx) => {
  const error = validateHybridAgreement(rate, hamaliRate);
  if (error) ctx.addIssue({ code: 'custom', path: ['rate'], message: error });
});

// Hydrated document arrays expose their persistence metadata as enumerable keys.
// Validate the same plain rows as lean reads, retaining strict unknown-key checks.
export const hybridRenewalsSchema = z.array(z.preprocess(value =>
  value && typeof value === 'object' && 'toObject' in value && typeof value.toObject === 'function'
    ? value.toObject() : value, renewal)).refine(
  rows => rows.every((row, i) => i === 0 || rows[i - 1].start < row.start),
  'Hybrid renewal dates must be unique and in increasing order',
);
export type HybridRenewal = z.infer<typeof renewal>;

type Terms = Pick<Grn, 'date' | 'rentType' | 'bagPrice' | 'hamaliRate' | 'hybridRenewals' | 'completedRentThrough'>;

function day(date: Date | string) {
  const parts = toKolkataDateParts(date);
  if (!parts || !z.string().date().safeParse(parts.ymd).success) throw new Error('Invalid Hybrid subscription date');
  return parts.ymd;
}

function boundaries(grn: Terms, end: string) {
  const start = day(grn.date);
  if (end < start) throw new Error('Activity cannot precede inward');
  if (grn.rentType === 'Seasonal') {
    return resolveSeasonalElapsedPeriods(start, end).map((period, i) => ({
      start: i ? day(extensionSnapshotDate(period.seasonYear, period.period)) : start,
      key: period.key,
    }));
  }
  return resolveMonthlyCycleBoundaryDates(start, end)
    .filter((_, i) => grn.rentType === 'Monthly' || i === 0 || i >= SEASONAL_3M_RENT_MONTHS)
    .map(date => ({ start: day(date), key: day(date) }));
}

/** Read confirmed terms only. Completed rent excludes the open period and settled storage. */
export function hybridSubscriptions(grn: Terms, asOf: Date, excluded: readonly string[] = []) {
  const end = day(asOf);
  const periods = boundaries(grn, end);
  const active = periods[periods.length - 1];
  const cutoff = grn.completedRentThrough && new Date(grn.completedRentThrough);
  const through = cutoff && day(cutoff);
  if (through && (!periods.slice(1).some(p => p.start === through)
    || cutoff?.getTime() !== Date.parse(through + 'T00:00:00+05:30'))) {
    throw new Error('Invalid Hybrid settlement boundary');
  }
  const history = hybridRenewalsSchema.parse(grn.hybridRenewals ?? []).filter(r => r.start <= end);
  if (history.some((r, i) => r.start !== periods[i + 1]?.start)) {
    throw new Error('Hybrid renewal must follow the original subscription calendar');
  }
  const pending = periods[history.length + 1];
  const { bagPrice, hamaliRate } = grn;
  const error = validateHybridAgreement(bagPrice, hamaliRate);
  if (error || bagPrice == null || hamaliRate == null) throw new Error(error ?? 'Missing Hybrid agreement');
  const net = (i: number) => i === 0
    ? deriveNetStorageRate(bagPrice, hamaliRate)
    : deriveNetStorageRate(history[i - 1].rate, history[i - 1].hamaliRate);
  const completed = periods.slice(0, -1);
  const missingCompleted = pending && pending !== active;
  const completedNet = missingCompleted ? null : Number(completed.reduce((sum, p, i) =>
    (through && p.start < through) || excluded.includes(p.key) ? sum : sum + net(i), 0).toFixed(2));
  const activeNet = pending ? null : net(completed.length);
  function requireBags(bags: number) {
    if (!Number.isSafeInteger(bags) || bags <= 0) throw new Error('Positive remaining bags required');
  }
  return {
    pendingStart: pending?.start,
    activeNet,
    outward(bags: number, hamaliRate: number) {
      requireBags(bags);
      if (completedNet == null || activeNet == null) {
        throw new Error('Confirm Hybrid renewal rate in GRN details for ' + pending.start);
      }
      const storage = completedNet + (excluded.includes(active.key) ? 0 : activeNet);
      const labor = calculateHamaliAmount(bags, hamaliRateSchema.parse(hamaliRate));
      return {
        expectedRentCharge: Number((storage * bags + labor).toFixed(2)),
        effectiveRates: { small: activeNet, big: activeNet },
        hamaliIncludedInExpectedRent: labor > 0,
      };
    },
    completedNet,
    settle(bags: number, closingSource = false, grnNumber?: string) {
      if (completedNet == null || (pending && !closingSource)) {
        const prefix = grnNumber ? 'GRN ' + grnNumber + ': ' : '';
        throw new Error(prefix + 'Confirm Hybrid renewal rate in GRN details for ' + pending.start);
      }
      requireBags(bags);
      return {
        amount: Number((completedNet * bags).toFixed(2)),
        completedRentThrough: completed.length ? new Date(active.start + 'T00:00:00+05:30') : undefined,
      };
    },
  };
}

/** The rate controller supplies only dated labor evidence, never the manual storage price. */
export function resolveHybridBoundaryHamali(
  start: string,
  commodity: { updatedAt?: Date; isHamaliApplicable?: boolean; hamaliRate?: number },
  versions: readonly RateVersionSnapshot[],
) {
  const evidence = new Set<number>();
  if (commodity.updatedAt && day(commodity.updatedAt) <= start) {
    if (commodity.isHamaliApplicable === false) evidence.add(0);
    else if (commodity.isHamaliApplicable && commodity.hamaliRate && commodity.hamaliRate > 0) {
      evidence.add(commodity.hamaliRate);
    }
  }
  for (const version of versions) {
    const current = version.effectiveFrom && day(version.effectiveFrom) <= start;
    const dated = version.rateHistory?.some(row => day(row.effectiveFrom) <= start &&
      (!row.effectiveTo || start < day(row.effectiveTo)));
    if (!current && !dated) continue;
    const snapshot = resolveCommodityRateAtDate(version, start)?.hamaliRate;
    if (snapshot != null) evidence.add(snapshot);
  }
  if (evidence.size !== 1) throw new Error('Missing or conflicting Hybrid Hamali evidence for ' + start);
  return hamaliRateSchema.parse([...evidence][0]);
}

export function hasHybridAgreement(grn: {
  bagType?: string | null; bagPrice?: number | null;
  smallBagPrice?: number | null; bigBagPrice?: number | null;
  hybridRenewals?: HybridRenewal[]; completedRentThrough?: Date;
}) {
  // S/B conversions store a flat display price alongside their period-specific rates.
  // Manual inward accepts only a single price. Confirmed history always takes precedence.
  const manualInward = grn.bagPrice != null && grn.smallBagPrice == null && grn.bigBagPrice == null;
  return grn.bagType === 'Hybrid' && (manualInward || !!grn.hybridRenewals?.length || !!grn.completedRentThrough);
}
