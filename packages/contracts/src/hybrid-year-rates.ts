import { z } from 'zod';
import { isHybridBagCategory } from './bags.js';
import { toKolkataDateParts } from './date-kolkata.js';
import type { RentType } from './grn-rent.js';
import { deriveNetStorageRate, validateSubscriptionRateAboveHamali } from './hamali.js';
import { resolveActiveSubscriptionPeriodKey, resolveUncompletedPeriodKeys } from './merge-periods.js';
import { shouldEvaluateSeasonalBreakdown } from './outward-seasonal-transition.js';
import { bagPriceSchema, calculateMonthlyElapsedCycles, resolveMonthlyCycleBoundaryDates } from './pricing.js';
import { resolveSeasonalElapsedPeriods, type SeasonalElapsedPeriod } from './seasonal-periods.js';

/** Normalizes legacy `null` values on read without persisting `null` for optional fields. */
export function omitNullOptional<T extends z.ZodTypeAny>(
  schema: T,
): z.ZodType<z.output<T> | undefined, z.ZodTypeDef, z.input<T> | null | undefined> {
  return z.preprocess((v) => (v === null || v === '' ? undefined : v), schema.optional());
}

export const yearlyHybridRateEntrySchema = z.object({
  seasonalRate: bagPriceSchema.optional(),
  monthlyRate: bagPriceSchema.optional(),
});
export type YearlyHybridRateEntry = z.infer<typeof yearlyHybridRateEntrySchema>;

export const yearlyHybridRatesSchema = z.record(
  z.string().regex(/^\d{4}$/, 'Year key must be a 4-digit calendar year'),
  yearlyHybridRateEntrySchema,
);
export type YearlyHybridRates = z.infer<typeof yearlyHybridRatesSchema>;

export const periodRatePairSchema = z.object({ small: z.number().min(0), big: z.number().min(0) });
export const periodRatesByKeySchema = z.record(z.string().min(1), periodRatePairSchema);
export type PeriodRatesByKey = z.infer<typeof periodRatesByKeySchema>;

export const yearlyHybridRatesOptionalSchema = omitNullOptional(yearlyHybridRatesSchema);
export const periodRatesByKeyOptionalSchema = omitNullOptional(periodRatesByKeySchema);

export interface HybridAdjustableYearRow {
  year: string;
  hasSeasonal: boolean;
  hasMonthly: boolean;
  seasonLocked: boolean;
  monthlyLocked: boolean;
  isAdjusted: boolean;
  seasonalRate?: number;
  monthlyRate?: number;
  carriedSeasonalRate?: number;
  carriedMonthlyRate?: number;
  periodKeys: string[];
}

export interface HybridAdjustableYearsInput {
  rentType: RentType;
  inwardDate: Date | string;
  operationalDate: Date | string;
  completedRentThrough?: Date | string | null;
  excludePeriodKeys?: string[];
  completedOnly?: boolean;
  baseSeasonalRate?: number | null;
  baseMonthlyRate?: number | null;
  yearlyHybridRates?: YearlyHybridRates;
  lockedPeriodKeys?: string[];
}

const pos = (v?: number | null): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;

function preSettledKeys(inwardDate: Date | string, through?: Date | string | null): string[] {
  if (!through) return [];
  const inParts = toKolkataDateParts(inwardDate);
  const throughParts = toKolkataDateParts(through);
  if (!inParts || !throughParts || throughParts.ymd < inParts.ymd) return [];
  const uncompleted = resolveUncompletedPeriodKeys(inwardDate, through);
  return resolveSeasonalElapsedPeriods(inwardDate, through)
    .filter((p) => !uncompleted.includes(p.key))
    .map((p) => p.key);
}

/** Identifies the agreed active period of previously repacked Hybrid stock so it stays protected. */
export function resolveRepackedLockedPeriodKeys(grn: {
  bagType?: string | null; rentType?: RentType | string | null; date?: Date | string; sortedAt?: Date | string | null;
  completedRentThrough?: Date | string | null; activeMovementId?: string | null; isSorted?: boolean | null;
  bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null;
}): string[] {
  const hasRepack = Boolean(grn.activeMovementId || grn.isSorted || grn.completedRentThrough);
  if (!isHybridBagCategory(grn.bagType) || !hasRepack || (pos(grn.smallBagPrice) ?? pos(grn.bigBagPrice) ?? pos(grn.bagPrice)) == null) return [];
  const anchor = grn.completedRentThrough ?? grn.sortedAt ?? grn.date;
  const activeKey = anchor ? resolveActiveSubscriptionPeriodKey(anchor) : null;
  const keys = activeKey ? [activeKey] : [];
  if (grn.date && anchor && (grn.rentType === 'Monthly' || grn.rentType === 'Seasonal_3M')) {
    const idx = Math.max(0, calculateMonthlyElapsedCycles(grn.date, anchor) - 1);
    keys.push(`CYCLE_${idx}`);
    const baseYr = grn.rentType === 'Seasonal_3M' && idx < 3 ? toKolkataDateParts(resolveMonthlyCycleBoundaryDates(grn.date, anchor)[0])?.year : undefined;
    if (baseYr) keys.push(`SEASON_${baseYr}`);
  }
  return Array.from(new Set(keys));
}

function collectEligiblePeriods(input: HybridAdjustableYearsInput): SeasonalElapsedPeriod[] {
  const isSeasonal = input.rentType !== 'Seasonal_3M' && shouldEvaluateSeasonalBreakdown({
    rentType: input.rentType, inwardDate: input.inwardDate, deliveryDate: input.operationalDate, hasSeasonalRates: true,
  });
  if (isSeasonal) {
    const excluded = new Set([
      ...(input.excludePeriodKeys ?? []),
      ...preSettledKeys(input.inwardDate, input.completedRentThrough),
      ...(input.completedOnly ? resolveUncompletedPeriodKeys(input.inwardDate, input.operationalDate) : []),
    ]);
    return resolveSeasonalElapsedPeriods(input.inwardDate, input.operationalDate).filter((p) => !excluded.has(p.key));
  }
  const boundaries = resolveMonthlyCycleBoundaryDates(input.inwardDate, input.operationalDate);
  const end = input.completedOnly ? Math.max(0, boundaries.length - 1) : boundaries.length;
  const repDay = input.completedRentThrough ? toKolkataDateParts(input.completedRentThrough)?.ymd : undefined;
  const opDay = toKolkataDateParts(input.operationalDate)?.ymd;
  const start = repDay && (!opDay || repDay <= opDay)
    ? Math.max(0, calculateMonthlyElapsedCycles(input.inwardDate, input.completedRentThrough!) - 1) : 0;
  const items: SeasonalElapsedPeriod[] = [];
  for (let i = start; i < end; i++) {
    const is3mBase = input.rentType === 'Seasonal_3M' && i < 3;
    if (is3mBase && i > 0) continue;
    const yr = toKolkataDateParts(boundaries[i])?.year;
    if (yr) items.push({ key: is3mBase ? `SEASON_${yr}` : `CYCLE_${i}`, label: String(yr), period: is3mBase ? 'SEASON' : 'JANUARY', seasonYear: yr, calendarYear: yr });
  }
  return items;
}

/** Dynamically derives unsettled years and carries prior effective rates forward until overridden. */
export function resolveHybridAdjustableYears(input: HybridAdjustableYearsInput): HybridAdjustableYearRow[] {
  const locked = new Set(input.lockedPeriodKeys ?? []);
  const byYear = new Map<string, { seasonalKeys: string[]; monthlyKeys: string[]; allKeys: string[] }>();
  for (const p of collectEligiblePeriods(input)) {
    const y = String(p.calendarYear);
    const entry = byYear.get(y) ?? { seasonalKeys: [], monthlyKeys: [], allKeys: [] };
    entry.allKeys.push(p.key);
    (p.period === 'SEASON' ? entry.seasonalKeys : entry.monthlyKeys).push(p.key);
    byYear.set(y, entry);
  }
  let prevS = pos(input.baseSeasonalRate);
  let prevM = pos(input.baseMonthlyRate);
  const rows: HybridAdjustableYearRow[] = [];
  for (const year of [...byYear.keys()].sort()) {
    const bucket = byYear.get(year)!;
    const hasSeasonal = bucket.seasonalKeys.length > 0;
    const hasMonthly = bucket.monthlyKeys.length > 0;
    const seasonLocked = hasSeasonal && bucket.seasonalKeys.every((k) => locked.has(k));
    const monthlyLocked = hasMonthly && bucket.monthlyKeys.every((k) => locked.has(k));
    const carriedSeasonalRate = hasSeasonal ? prevS : undefined;
    const carriedMonthlyRate = hasMonthly ? prevM : undefined;
    const override = input.yearlyHybridRates?.[year];
    const adjS = !seasonLocked ? pos(override?.seasonalRate) : undefined;
    const adjM = !monthlyLocked ? pos(override?.monthlyRate) : undefined;
    const seasonalRate = hasSeasonal ? (adjS ?? prevS) : undefined;
    const monthlyRate = hasMonthly ? (adjM ?? prevM) : undefined;
    if (seasonalRate != null) prevS = seasonalRate;
    if (monthlyRate != null) prevM = monthlyRate;
    rows.push({
      year, hasSeasonal, hasMonthly, seasonLocked, monthlyLocked,
      isAdjusted: adjS != null || adjM != null,
      seasonalRate, monthlyRate, carriedSeasonalRate, carriedMonthlyRate, periodKeys: bucket.allKeys,
    });
  }
  return rows;
}

/** Resolves effective periodRatesByKey (preserving 1x Hamali on first eligible period) for Seasonal breakdown SSOT. */
export function resolveHybridPeriodRatesByKey(params: Omit<HybridAdjustableYearsInput, 'rentType'> & {
  rentType?: RentType; hamaliRate?: number | null; isRatesInclusiveOfHamali?: boolean; hamaliAlreadySettled?: boolean;
}): PeriodRatesByKey | undefined {
  const normalized: HybridAdjustableYearsInput = { ...params, rentType: params.rentType ?? 'Seasonal' };
  const rows = resolveHybridAdjustableYears(normalized);
  if (rows.length === 0) return undefined;
  const elapsed = resolveSeasonalElapsedPeriods(normalized.inwardDate, normalized.operationalDate);
  const firstEligible = params.hamaliAlreadySettled ? undefined : elapsed[0]?.key;
  const h = pos(params.hamaliRate) ?? 0;
  const deduct = (params.isRatesInclusiveOfHamali ?? h > 0) && h > 0;
  const rowByYear = new Map(rows.map((r) => [r.year, r]));
  const result: PeriodRatesByKey = {};
  for (const p of elapsed) {
    const yr = rowByYear.get(String(p.calendarYear));
    if (!yr || !yr.periodKeys.includes(p.key)) continue;
    const gross = p.period === 'SEASON' ? (yr.seasonalRate ?? pos(params.baseSeasonalRate)) : (yr.monthlyRate ?? pos(params.baseMonthlyRate));
    if (gross == null || gross <= 0) continue;
    const eff = !deduct || (firstEligible != null && p.key === firstEligible) ? gross : deriveNetStorageRate(gross, h);
    result[p.key] = { small: eff, big: eff };
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** Resolves effective yearly Monthly rates mapped by calendar year string for Monthly & Seasonal_3M SSOT. */
export function resolveHybridYearlyMonthlyRatesMap(input: HybridAdjustableYearsInput): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of resolveHybridAdjustableYears(input)) {
    if (row.monthlyRate != null && row.monthlyRate > 0) out[row.year] = row.monthlyRate;
  }
  return out;
}

/** Resolves Hybrid storage-only settlement rate context for computeRepackPriorStockBill. */
export function resolveHybridPriorStockPricing(params: {
  effectiveRentType: RentType; inwardDate: Date | string; movementDate: Date | string;
  completedRentThrough?: Date | string | null; excludePeriodKeys: string[]; lockedPeriodKeys?: string[];
  seasonalSmall: number; monthlySmall: number; bagPrice?: number | null; hamaliRate: number;
  yearlyHybridRates?: YearlyHybridRates; periodRatesByKey?: PeriodRatesByKey; hybridMovement?: 'continuing' | 'mergeSource';
}) {
  const s = params.seasonalSmall || params.bagPrice || params.monthlySmall || 0;
  const m = params.monthlySmall || params.bagPrice || params.seasonalSmall || 0;
  const yrArgs = { rentType: params.effectiveRentType, inwardDate: params.inwardDate, operationalDate: params.movementDate,
    completedRentThrough: params.completedRentThrough, excludePeriodKeys: params.excludePeriodKeys,
    lockedPeriodKeys: params.lockedPeriodKeys, completedOnly: true, baseSeasonalRate: s, baseMonthlyRate: m, yearlyHybridRates: params.yearlyHybridRates };
  const rows = resolveHybridAdjustableYears(yrArgs);
  if (rows.length === 0) return { skip: true as const, s, m };
  if (params.hybridMovement && s <= 0 && m <= 0 && !params.periodRatesByKey) throw new Error('Hybrid rate is required and must exceed Hamali');
  const yearlyMonthlyMap = params.yearlyHybridRates
    ? Object.fromEntries(rows.filter((r) => r.monthlyRate != null && r.monthlyRate > 0).map((r) => [r.year, r.monthlyRate!])) : undefined;
  const periodRatesByKey = params.periodRatesByKey ?? resolveHybridPeriodRatesByKey({ ...yrArgs, hamaliRate: params.hamaliRate, hamaliAlreadySettled: true });
  return { skip: false as const, s, m, yearlyMonthlyMap, periodRatesByKey };
}

/** Validates year-wise Hybrid rate overrides against dynamic eligible years & Hamali floor. */
export function validateYearlyHybridRates(
  params: HybridAdjustableYearsInput & { hamaliRate?: number | null },
): string | null {
  const overrides = params.yearlyHybridRates;
  if (!overrides || Object.keys(overrides).length === 0) return null;
  const byYear = new Map(resolveHybridAdjustableYears(params).map((r) => [r.year, r]));
  for (const [year, entry] of Object.entries(overrides)) {
    const row = byYear.get(year);
    if (!row) return `Year ${year} has no eligible unsettled Hybrid period`;
    if (entry.seasonalRate !== undefined) {
      if (!row.hasSeasonal || row.seasonLocked) return `Seasonal rate adjustment is not applicable for ${year}`;
      const err = validateSubscriptionRateAboveHamali(entry.seasonalRate, params.hamaliRate, `${year} seasonal rate`);
      if (err) return err;
    }
    if (entry.monthlyRate !== undefined) {
      if (!row.hasMonthly || row.monthlyLocked) return `Monthly rate adjustment is not applicable for ${year}`;
      const err = validateSubscriptionRateAboveHamali(entry.monthlyRate, params.hamaliRate, `${year} monthly rate`);
      if (err) return err;
    }
  }
  return null;
}
