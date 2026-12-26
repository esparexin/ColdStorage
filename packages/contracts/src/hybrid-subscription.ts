import { z } from 'zod';
import { toKolkataDateParts } from './date-kolkata.js';
import { resolveHybridAgreement } from './discriminated-pricing.js';
import type { RentType } from './grn-rent.js';
import { deriveNetStorageRate, hamaliRateSchema, validateSubscriptionRateAboveHamali } from './hamali.js';
import { resolveEffectiveGrnRentType } from './outward-seasonal-transition.js';
import { bagPriceSchema, resolveMonthlyCycleBoundaryDates } from './pricing.js';
import { extensionSnapshotDate } from './rent-extension.js';
import { resolveSeasonalElapsedPeriods } from './seasonal-periods.js';

export const confirmHybridRateSchema = z.object({
  start: z.string().date(), rate: bagPriceSchema.multipleOf(0.01),
}).strict();
export const hybridRenewalSchema = confirmHybridRateSchema.extend({
  hamaliRate: hamaliRateSchema, confirmedBy: z.string().min(1), confirmedAt: z.coerce.date(),
});
export type HybridRenewal = z.infer<typeof hybridRenewalSchema>;

interface Terms {
  date: Date | string; rentType: RentType; completedRentThrough?: Date | string | null;
  hybridRenewals?: HybridRenewal[] | null;
  bagType?: string | null; bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null;
  hamaliRate?: number | null;
}
function day(date: Date | string) {
  const parts = toKolkataDateParts(date);
  if (!parts) throw new Error('Invalid Hybrid subscription date');
  return parts.ymd;
}

export function hybridNetRate(rate: number, hamali: number) {
  const error = validateSubscriptionRateAboveHamali(rate, hamali, 'Hybrid rate');
  if (error) throw new Error(error);
  return deriveNetStorageRate(rate, hamali);
}

// The date belongs to the original GRN calendar, independent of stock movements.
export function hybridSubscriptions(grn: Terms, asOf: Date | string,
  manual = resolveHybridAgreement(grn), excluded: string[] = []) {
  const start = day(grn.date), end = day(asOf);
  const type = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: start, asOfDate: end });
  const periods = type === 'Seasonal'
    ? resolveSeasonalElapsedPeriods(start, end).map((p, i) => ({
        key: p.key, monthly: p.period !== 'SEASON',
        start: day(i ? extensionSnapshotDate(p.seasonYear, p.period) : grn.date),
      }))
    : resolveMonthlyCycleBoundaryDates(start, end)
        .filter((_, i) => type === 'Monthly' || !i || i >= 3)
        .map((date, i) => ({ key: day(date), start: day(date), monthly: type === 'Monthly' || i > 0 }));
  const through = grn.completedRentThrough && day(grn.completedRentThrough);
  const confirmations = new Map(grn.hybridRenewals?.map(r => [r.start, r]));
  const rows = periods.map((p, i) => {
    const renewal = confirmations.get(p.start);
    const rate = i ? renewal?.rate : (p.monthly ? manual.monthlyRate : manual.seasonalRate) || manual.flatRate;
    const hamali = i ? renewal?.hamaliRate : grn.hamaliRate ?? 0;
    const settled = excluded.includes(p.key) || Boolean(through && periods[i + 1] && periods[i + 1].start <= through);
    const net = rate && hamali != null && rate > hamali ? hybridNetRate(rate, hamali) : null;
    return { ...p, rate, hamali, settled, net, renewal: i > 0 };
  });
  const pending = rows.find(p => !p.settled && p.net == null);
  const error = pending && (pending.renewal ? 'Confirm Hybrid renewal rate in GRN details for ' + pending.start
    : 'Hybrid rate is required and must exceed Hamali for ' + pending.start);
  const payable = rows.filter(p => !p.settled);
  const active = rows.at(-1);
  const sum = (completed: boolean) => Number(payable.reduce((n, p) =>
    n + (completed && p === active ? 0 : p.net ?? 0), 0).toFixed(2));
  const gross = (bags: number, embedded: number) => error ? 0 : Number(((sum(false) + embedded) * bags).toFixed(2));
  const prices = {
    bagPrice: active?.rate, seasonalBagPrice: rows.filter(p => !p.monthly).at(-1)?.rate,
    monthlyBagPrice: rows.filter(p => p.monthly).at(-1)?.rate,
  };
  return { prices, rows, active, pending, error, gross, net: error ? null : sum(false), completed: pending && pending !== active ? null : sum(true) };
}

// First explicit Hybrid agreement when a non-Hybrid lot changes category mid-calendar.
export function initialHybridConfirmation(grn: Terms, date: Date, manual: ReturnType<typeof resolveHybridAgreement>,
  hamaliRate: number, confirmedBy: string): HybridRenewal | undefined {
  const active = hybridSubscriptions(grn, date).active;
  if (!active?.renewal || active.rate != null) return;
  const rate = active.monthly ? manual.monthlyRate : manual.seasonalRate;
  if (!rate) throw new Error('Enter the agreed Hybrid rate per bag');
  hybridNetRate(rate, hamaliRate);
  return { start: active.start, rate, hamaliRate, confirmedBy, confirmedAt: new Date() };
}
