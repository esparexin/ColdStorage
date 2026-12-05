import { z } from 'zod';
import type { BagType } from './bags.js';
import { toKolkataDateParts } from './date-kolkata.js';
import { deriveNetStorageRate } from './hamali.js';
import { bagPriceSchema, calculateRentAmount } from './pricing.js';
import { extensionSnapshotDate, type ExtensionPeriod } from './rent-extension.js';

/**
 * Price Controller rate SSOT (same-GRN lifecycle).
 *
 * One authoritative rate row per (commodity, rent type). Seasonal and monthly
 * rates are stored separately and stay distinct even when numerically equal:
 * - Seasonal small/big rate = total per-bag price for the whole season.
 * - Monthly small/big rate = per-bag price for one month.
 *
 * Historical GRN obligations are never rewritten from these rows; the backend
 * validates newly submitted rates against the active row and records the
 * agreed rate immutably on the GRN / period row at finalization time.
 */
export const commodityRentTypeSchema = z.enum(['Monthly', 'Seasonal']);
export type CommodityRentType = z.infer<typeof commodityRentTypeSchema>;

/**
 * Controller normalization (F1): Seasonal_3M lots bill from the canonical
 * Seasonal controller row. Billing stays distinct (3M base + monthly extra);
 * only the rate lookup is shared. Never converts 3M into ordinary Seasonal rent.
 */
export function resolveControllerRentType(rentType: string): CommodityRentType {
  return rentType === 'Seasonal_3M' ? 'Seasonal' : (rentType as CommodityRentType);
}

export const commodityRateVersionSchema = z.object({
  version: z.number().int().min(1),
  smallRate: bagPriceSchema,
  bigRate: bagPriceSchema,
  hamaliRate: z.number().min(0).nullish(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullish(),
});

export type CommodityRateVersion = z.infer<typeof commodityRateVersionSchema>;

export const commodityRateSchema = z.object({
  id: z.string().min(1),
  commodityId: z.string().min(1),
  rentType: commodityRentTypeSchema,
  smallRate: bagPriceSchema,
  bigRate: bagPriceSchema,
  /** @deprecated Dormant: hamali rate is configured at the Commodity master level. Retained for historical schema compatibility. */
  hamaliRate: z.number().min(0).nullish(),
  isActive: z.boolean().default(true),
  hamaliSnapshot: z.number().min(0).nullish(),
  effectiveFrom: z.coerce.date().optional(),
  rateHistory: z.array(commodityRateVersionSchema).optional(),
  createdAt: z.date().optional(),
  updatedAt: z.date().optional(),
});

export type CommodityRate = z.infer<typeof commodityRateSchema>;

export const upsertCommodityRateSchema = z.object({
  commodityId: z.string().trim().min(1, 'Commodity ID is required'),
  rentType: commodityRentTypeSchema,
  smallRate: bagPriceSchema,
  bigRate: bagPriceSchema,
  /** @deprecated Dormant: hamali rate is configured at the Commodity master level. */
  hamaliRate: z.number().min(0).nullish(),
  isActive: z.boolean().optional(),
  effectiveFrom: z.coerce.date().optional(),
});

export type UpsertCommodityRateInput = z.infer<typeof upsertCommodityRateSchema>;

/**
 * Atomic batch update (F2): Seasonal + Monthly submitted as one logical
 * operation. All rows validate before any write; no partial success.
 */
export const upsertCommodityRateBatchSchema = z.object({
  commodityId: z.string().trim().min(1, 'Commodity ID is required'),
  rates: z.array(z.object({
    rentType: commodityRentTypeSchema,
    smallRate: bagPriceSchema,
    bigRate: bagPriceSchema,
    isActive: z.boolean().optional(),
    effectiveFrom: z.coerce.date().optional(),
  })).min(1).max(2).refine(
    (rows) => new Set(rows.map((r) => r.rentType)).size === rows.length,
    'Duplicate rent types in batch',
  ),
});

export type UpsertCommodityRateBatchInput = z.infer<typeof upsertCommodityRateBatchSchema>;

export const commodityRateQuerySchema = z.object({
  commodityId: z.string().trim().min(1, 'Commodity ID is required'),
  rentType: commodityRentTypeSchema,
});

export type CommodityRateQuery = z.infer<typeof commodityRateQuerySchema>;

export interface RateForBags {
  small: number;
  big: number;
}

/** Picks the applicable small/big pair from an active rate row. */
export function pickRateForBags(rate: Pick<CommodityRate, 'smallRate' | 'bigRate'>): RateForBags {
  return { small: rate.smallRate, big: rate.bigRate };
}

/**
 * Same-GRN period charge from a month-start snapshot, via the canonical
 * `calculateRentAmount` SSOT (no duplicated formula).
 * - SEASON: whole-season total (never × months).
 * - JANUARY/FEBRUARY: one month at the monthly rate.
 * S+B and S/B snapshots keep their small/big split; single bag types resolve
 * to the matching side.
 */
export function calculatePeriodRent(input: {
  period: ExtensionPeriod;
  bagType: BagType | null | undefined;
  snapshotSmallBags: number;
  snapshotBigBags: number;
  smallRate: number;
  bigRate: number;
}): number {
  const total = input.snapshotSmallBags + input.snapshotBigBags;
  const useSplit = input.bagType === 'S+B' || input.bagType === 'S/B';
  return calculateRentAmount({
    rentType: input.period === 'SEASON' ? 'Seasonal' : 'Monthly',
    bags: total,
    bagType: input.bagType ?? undefined,
    smallBags: input.snapshotSmallBags,
    bigBags: input.snapshotBigBags,
    smallBagPrice: useSplit ? input.smallRate : undefined,
    bigBagPrice: useSplit ? input.bigRate : undefined,
    bagPrice: useSplit ? undefined : input.bagType === 'B' ? input.bigRate : input.smallRate,
    rentMonths: 1,
  });
}

/**
 * Period charge plus the effective per-bag rate actually charged (weighted
 * average across the snapshot for S+B splits). Canonical home for the
 * effective-rate derivation so services never divide outside contracts.
 */
export function resolvePeriodEffectiveRate(input: {
  period: ExtensionPeriod;
  bagType: BagType | null | undefined;
  snapshotSmallBags: number;
  snapshotBigBags: number;
  smallRate: number;
  bigRate: number;
}): { calculatedAmount: number; bagRate: number } {
  const calculatedAmount = calculatePeriodRent(input);
  const total = input.snapshotSmallBags + input.snapshotBigBags;
  return { calculatedAmount, bagRate: total > 0 ? Number((calculatedAmount / total).toFixed(2)) : 0 };
}

export interface RateVersionSnapshot {
  smallRate: number;
  bigRate: number;
  hamaliSnapshot?: number | null;
  effectiveFrom?: Date | string | null;
  rateHistory?: Array<{
    version?: number;
    smallRate: number;
    bigRate: number;
    hamaliRate?: number | null;
    effectiveFrom: Date | string;
    effectiveTo?: Date | string | null;
  }>;
}

/**
 * Resolves the commodity rate version active on a given calendar boundary (Asia/Kolkata).
 * Preserves earliest historical version for boundaries prior to any later revisions.
 */
export function resolveCommodityRateAtDate(
  rate: RateVersionSnapshot | null | undefined,
  asOfDate: Date | string,
): { smallRate: number; bigRate: number; hamaliRate: number | null } | null {
  if (!rate) return null;
  const targetYmd = toKolkataDateParts(asOfDate)?.ymd;
  const history = [...(rate.rateHistory ?? [])].sort((a, b) => (a.version ?? 0) - (b.version ?? 0));
  const entries = [
    ...history.map((h) => ({ smallRate: h.smallRate, bigRate: h.bigRate, hamaliRate: h.hamaliRate ?? null, effectiveFrom: h.effectiveFrom })),
    { smallRate: rate.smallRate, bigRate: rate.bigRate, hamaliRate: rate.hamaliSnapshot ?? null, effectiveFrom: rate.effectiveFrom },
  ];
  if (!targetYmd || entries.length === 1) {
    const active = entries[entries.length - 1];
    return { smallRate: active.smallRate, bigRate: active.bigRate, hamaliRate: active.hamaliRate };
  }
  for (let i = entries.length - 1; i >= 1; i -= 1) {
    const entryYmd = toKolkataDateParts(entries[i].effectiveFrom)?.ymd;
    if (entryYmd && entryYmd <= targetYmd) {
      return { smallRate: entries[i].smallRate, bigRate: entries[i].bigRate, hamaliRate: entries[i].hamaliRate };
    }
  }
  const first = entries[0];
  return { smallRate: first.smallRate, bigRate: first.bigRate, hamaliRate: first.hamaliRate };
}

/**
 * Derives boundary-effective period rates for subsequent SEASON and JANUARY/FEBRUARY
 * subscriptions, deducting boundary Hamali on every period after the first eligible one.
 */
export function resolveSeasonalRenewalPeriodRates(input: {
  elapsedPeriods: Array<{ key: string; period: ExtensionPeriod; seasonYear: number }>;
  firstEligibleKey?: string;
  firstSeasonKey?: string;
  hamaliAlreadySettled?: boolean;
  seasonalRateDoc?: RateVersionSnapshot | null;
  monthlyRateDoc?: RateVersionSnapshot | null;
  fallbackMonthlyRates: RateForBags;
  commodityHamaliRate?: number | null;
  isHamaliApplicable?: boolean;
  isRatesInclusiveOfHamali?: boolean;
}): Record<string, RateForBags> {
  const result: Record<string, RateForBags> = {};
  const isInclusive = input.isRatesInclusiveOfHamali ?? true;
  const firstKey = input.hamaliAlreadySettled
    ? undefined
    : (input.firstEligibleKey ?? input.elapsedPeriods[0]?.key ?? input.firstSeasonKey);
  for (const p of input.elapsedPeriods) {
    if (firstKey != null && p.key === firstKey) continue;
    const boundaryDate = extensionSnapshotDate(p.seasonYear, p.period);
    if (p.period === 'SEASON') {
      const resolved = resolveCommodityRateAtDate(input.seasonalRateDoc, boundaryDate);
      if (!resolved) continue;
      const boundaryHamali = input.isHamaliApplicable ? (resolved.hamaliRate ?? input.commodityHamaliRate ?? 0) : 0;
      const useNet = isInclusive && boundaryHamali > 0;
      result[p.key] = {
        small: useNet ? deriveNetStorageRate(resolved.smallRate, boundaryHamali) : resolved.smallRate,
        big: useNet ? deriveNetStorageRate(resolved.bigRate, boundaryHamali) : resolved.bigRate,
      };
    } else {
      const resolved = resolveCommodityRateAtDate(input.monthlyRateDoc, boundaryDate);
      const raw = resolved ? { small: resolved.smallRate, big: resolved.bigRate } : input.fallbackMonthlyRates;
      const boundaryHamali = input.isHamaliApplicable ? (resolved?.hamaliRate ?? resolveCommodityRateAtDate(input.seasonalRateDoc, boundaryDate)?.hamaliRate ?? input.commodityHamaliRate ?? 0) : 0;
      const useNet = isInclusive && boundaryHamali > 0;
      result[p.key] = {
        small: useNet ? deriveNetStorageRate(raw.small, boundaryHamali) : raw.small,
        big: useNet ? deriveNetStorageRate(raw.big, boundaryHamali) : raw.big,
      };
    }
  }
  return result;
}
