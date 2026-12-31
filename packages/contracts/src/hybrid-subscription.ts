import { z } from 'zod';
import { isHybridBagCategory } from './bags.js';
import { toKolkataDateParts } from './date-kolkata.js';
import { resolveHybridAgreement, type OutwardHybridRateInput } from './discriminated-pricing.js';
import type { RentType } from './grn-rent.js';
import { deriveNetStorageRate, hamaliRateSchema, validateSubscriptionRateAboveHamali } from './hamali.js';
import { resolveEffectiveGrnRentType } from './outward-seasonal-transition.js';
import { bagPriceSchema, resolveMonthlyCycleBoundaryDates } from './pricing.js';
import { activeStorageStart } from './repack-two-bill.js';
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

/** Resolves prior-stock Hybrid rates, giving persisted GRN Hybrid terms priority over manual overrides. */
export function resolvePriorStockHybridAgreement(
  grn: Parameters<typeof resolveHybridAgreement>[0],
  input: OutwardHybridRateInput = {},
  isHybrid = isHybridBagCategory(grn.bagType),
) {
  const hasStored = isHybrid && (grn.bagPrice != null || grn.smallBagPrice != null || grn.bigBagPrice != null);
  return resolveHybridAgreement(
    grn,
    hasStored ? { seasonalBagPrice: input.seasonalBagPrice, monthlyBagPrice: input.monthlyBagPrice } : input,
  );
}

/** Centralizes effective storage start & completed-through anchor across Outward UI, validation, and backend. */
export function resolveOutwardStorageContext<T extends Date | string>(
  grn: { date: T; completedRentThrough?: T | null; rentType?: RentType | null },
  isSeasonalEval: boolean,
  preSettled?: T | null,
): { inwardDate: T; completedRentThrough: T | undefined } {
  return {
    inwardDate: isSeasonalEval ? activeStorageStart(grn) : grn.date,
    completedRentThrough: isSeasonalEval ? undefined : (preSettled ?? grn.completedRentThrough ?? undefined),
  };
}

// Single agreed inclusive Hybrid price (§1.4): carries forward without renewal prompts or multi-period multiplication.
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
  const legacyRate = grn.hybridRenewals?.at(-1)?.rate;
  const legacyHamali = grn.hybridRenewals?.at(-1)?.hamaliRate;
  const agreed = (active: { monthly: boolean }) =>
    (active.monthly ? manual.monthlyRate : manual.seasonalRate) ?? manual.flatRate ?? legacyRate;
  const hamali = grn.hamaliRate ?? legacyHamali ?? 0;
  const rows = periods.map((p, i) => {
    const rate = agreed(p);
    const settled = excluded.includes(p.key) || Boolean(through && periods[i + 1] && periods[i + 1].start <= through);
    const net = rate && hamali != null && rate > hamali ? hybridNetRate(rate, hamali) : null;
    return { ...p, rate, hamali, settled, net, renewal: false };
  });
  const active = rows.at(-1);
  const activeSettled = Boolean(active && excluded.includes(active.key));
  const pending = active && !activeSettled && active.net == null ? active : undefined;
  const error = pending ? 'Hybrid rate is required and must exceed Hamali for ' + pending.start : undefined;
  const activeNet = active && !activeSettled ? (active.net ?? 0) : 0;
  const gross = (bags: number, embedded: number) => error ? 0 : Number(((activeNet + embedded) * bags).toFixed(2));
  const prices = {
    bagPrice: active?.rate ?? manual.flatRate ?? undefined,
    seasonalBagPrice: manual.seasonalRate ?? undefined,
    monthlyBagPrice: manual.monthlyRate ?? undefined,
  };
  return {
    prices, rows, active, pending, error, gross,
    net: error ? null : activeNet,
    completed: error ? null : activeNet,
  };
}
