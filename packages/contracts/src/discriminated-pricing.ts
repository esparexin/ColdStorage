import { toKolkataDateParts } from './date-kolkata.js';
import { isHybridBagCategory } from './bags.js';
import { validateSubscriptionRateAboveHamali } from './hamali.js';
import type { CanonicalBagRate } from './pricing.js';

/**
 * Discriminated bag-pricing contract (SSOT).
 * Prevents Hybrid single-rate fields from polluting S/B calculations and vice-versa.
 */
export interface SbOutwardPricing {
  isHybrid: false;
  seasonalRates: CanonicalBagRate;
  monthlyRates: CanonicalBagRate;
  smallBags: number;
  bigBags: number;
  // Disallow Hybrid scalar price overrides on S/B
  seasonalBagPrice?: never;
  monthlyBagPrice?: never;
  bagPrice?: never;
}

export interface HybridOutwardPricing {
  isHybrid: true;
  totalBags: number;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  bagPrice?: number | null;
  // Disallow S/B rate overrides on Hybrid
  seasonalRates?: never;
  monthlyRates?: never;
  smallBags?: never;
  bigBags?: never;
}

export type DiscriminatedOutwardPricing = SbOutwardPricing | HybridOutwardPricing;

export interface ResolvedOutwardBreakdownRates {
  isHybrid: boolean;
  effectiveSeasonalRates: CanonicalBagRate;
  effectiveMonthlyRates: CanonicalBagRate;
  smallBags: number;
  bigBags: number;
}

/**
 * Resolves effective rates and bag counts according to the discriminated bag-pricing SSOT.
 * Guarantees that S/B calculations preserve differential Small and Big rates.
 */
export function resolveDiscriminatedOutwardRates(
  pricing: DiscriminatedOutwardPricing,
): ResolvedOutwardBreakdownRates {
  if (pricing.isHybrid) {
    const sPrice = pricing.seasonalBagPrice ?? pricing.bagPrice ?? 0;
    const mPrice = pricing.monthlyBagPrice ?? pricing.bagPrice ?? 0;
    return {
      isHybrid: true,
      effectiveSeasonalRates: { small: sPrice, big: sPrice },
      effectiveMonthlyRates: { small: mPrice, big: mPrice },
      smallBags: pricing.totalBags,
      bigBags: 0,
    };
  }

  return {
    isHybrid: false,
    effectiveSeasonalRates: pricing.seasonalRates,
    effectiveMonthlyRates: pricing.monthlyRates,
    smallBags: pricing.smallBags,
    bigBags: pricing.bigBags,
  };
}

/** Only a Hybrid lot can carry a Hybrid agreement. S/B fields are not Hybrid prices. */
export function resolveHybridAgreement(
  grn: { date?: Date | string; bagType?: string | null; rentType: string; bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null },
  input: Pick<HybridOutwardPricing, 'bagPrice' | 'seasonalBagPrice' | 'monthlyBagPrice'> = {},
) {
  const stored = isHybridBagCategory(grn.bagType);
  const flat = stored ? grn.bagPrice : null;
  const month = toKolkataDateParts(grn.date)?.month;
  const monthlyStart = grn.rentType === 'Monthly' || (grn.rentType === 'Seasonal' && month != null && month < 2);
  const seasonal = stored ? grn.smallBagPrice ?? (!monthlyStart ? flat : null) : null;
  const monthly = stored ? grn.bigBagPrice ?? (monthlyStart ? flat : null) : null;
  return {
    seasonalRate: seasonal ?? input.seasonalBagPrice ?? input.bagPrice ?? null,
    monthlyRate: monthly ?? input.monthlyBagPrice ?? input.bagPrice ?? null,
    flatRate: flat ?? input.bagPrice ?? null,
  };
}

export interface OutwardHybridRateInput {
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
}

/**
 * Resolves outward Hybrid manual rates without cross-filling Seasonal and Monthly rates.
 * When `respectExplicitClear` is true, `null` marks an explicitly cleared field so stored GRN rates
 * are not silently revived, while `undefined` preserves untouched stored terms.
 */
export function resolveOutwardHybridAgreement(
  grn: Parameters<typeof resolveHybridAgreement>[0],
  input: OutwardHybridRateInput = {},
  options: { respectExplicitClear?: boolean } = {},
) {
  const stored = resolveHybridAgreement(grn);
  const clear = options.respectExplicitClear === true;
  const pick = (val: number | null | undefined, fallback: number | null) =>
    clear && val === null ? null : (val ?? fallback);
  const flatInput = input.bagPrice ?? null;
  const anyCleared =
    clear && (input.bagPrice === null || input.seasonalBagPrice === null || input.monthlyBagPrice === null);
  return {
    seasonalRate: pick(input.seasonalBagPrice, flatInput ?? stored.seasonalRate),
    monthlyRate: pick(input.monthlyBagPrice, flatInput ?? stored.monthlyRate),
    flatRate: clear && input.bagPrice === null ? null : (flatInput ?? (anyCleared ? null : stored.flatRate)),
  };
}

/** Centralized visibility-aware Hybrid manual rate validation shared across frontend and backend. */
export function validateOutwardHybridRates(params: {
  showSeasonalRate: boolean;
  showMonthlyRate: boolean;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  bagPrice?: number | null;
  hamaliRate?: number | null;
  backendLabels?: boolean;
}): { seasonalBagPrice?: string; monthlyBagPrice?: string; bagPrice?: string } {
  const errors: { seasonalBagPrice?: string; monthlyBagPrice?: string; bagPrice?: string } = {};
  const check = (val: number | null | undefined, missingMsg: string, hamaliLabel: string): string | undefined => {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return missingMsg;
    return validateSubscriptionRateAboveHamali(val, params.hamaliRate, hamaliLabel) ?? undefined;
  };
  if (params.showSeasonalRate || params.showMonthlyRate) {
    if (params.showSeasonalRate) {
      const err = check(
        params.seasonalBagPrice,
        params.backendLabels ? 'Hybrid rate is required for Seasonal storage' : 'Please enter a valid seasonal rate per bag',
        params.backendLabels ? 'Hybrid seasonal rate' : 'Seasonal rate',
      );
      if (err) errors.seasonalBagPrice = err;
    }
    if (params.showMonthlyRate) {
      const err = check(
        params.monthlyBagPrice,
        params.backendLabels ? 'Hybrid rate is required for Monthly storage' : 'Please enter a valid monthly rate per bag',
        params.backendLabels ? 'Hybrid monthly rate' : 'Monthly rate',
      );
      if (err) errors.monthlyBagPrice = err;
    }
  } else {
    const err = check(params.bagPrice, 'Please enter a valid price per bag', 'Hybrid rate');
    if (err) errors.bagPrice = err;
  }
  return errors;
}
