import { z } from 'zod';
import { isHybridBagCategory, toOperationalBagType, type OperationalBagType } from './bags.js';
import { chamberTextSchema } from './common.js';
import { calculateHamaliAmount } from './hamali.js';
import { hasPositiveHybridRate, HYBRID_RATE_REQUIRED_MESSAGE } from './internal-movement.js';

export const repackBillingDecisionSchema = z.enum(['GENERATE', 'DEFER']);
export type RepackBillingDecision = z.infer<typeof repackBillingDecisionSchema>;

/** Canonical UI button & notice copy shared across Merge, Ownership Transfer, and Standalone Repacking. */
export const REPACK_DECISION_COPY = {
  sectionLabel: 'Repacking Hamali Generation *',
  generateLabel: 'Generate Hamali Charge',
  deferLabel: 'Do Not Generate Now',
} as const;

export interface RepackBagCountInput {
  bagType?: string | null;
  smallBags?: number | '' | null;
  bigBags?: number | '' | null;
  quantity?: number | '' | null;
  fallbackBags?: number;
}

/**
 * Single SSOT resolving total repacked bags from either S/B (small + big) or Hybrid (quantity),
 * safely treating empty strings and nullish values as 0 unless fallbackBags is supplied.
 */
export function resolveRepackedBagCount(input: RepackBagCountInput): number {
  const isHybrid = isHybridBagCategory(input.bagType);
  if (isHybrid) {
    if (typeof input.quantity === 'number' && Number.isFinite(input.quantity) && input.quantity >= 0) {
      return input.quantity;
    }
    return input.fallbackBags ?? 0;
  }
  const hasExplicitSb = typeof input.smallBags === 'number' || typeof input.bigBags === 'number';
  if (hasExplicitSb) {
    const small = typeof input.smallBags === 'number' && Number.isFinite(input.smallBags) ? Math.max(0, input.smallBags) : 0;
    const big = typeof input.bigBags === 'number' && Number.isFinite(input.bigBags) ? Math.max(0, input.bigBags) : 0;
    return small + big;
  }
  return input.fallbackBags ?? 0;
}

export interface RepackHamaliSummaryInput extends RepackBagCountInput {
  isRepackSelected: boolean;
  hamaliRate?: number | null;
}

export interface RepackHamaliSummary {
  isRepackSelected: boolean;
  decision: RepackBillingDecision;
  bagType: OperationalBagType;
  totalBags: number;
  hamaliRate: number;
  hamaliCharge: number;
}

/** Canonical SSOT calculating Repacking Hamali charges across Merge, Ownership Transfer, and Repacking. */
export function calculateRepackHamaliSummary(input: RepackHamaliSummaryInput): RepackHamaliSummary {
  const bagType = toOperationalBagType(input.bagType);
  if (!input.isRepackSelected) {
    return {
      isRepackSelected: false,
      decision: 'DEFER',
      bagType,
      totalBags: 0,
      hamaliRate: 0,
      hamaliCharge: 0,
    };
  }
  const totalBags = resolveRepackedBagCount(input);
  const effectiveRate = typeof input.hamaliRate === 'number' && Number.isFinite(input.hamaliRate) && input.hamaliRate > 0
    ? Number(input.hamaliRate.toFixed(2))
    : 0;
  const hamaliCharge = totalBags > 0 && effectiveRate > 0 ? calculateHamaliAmount(totalBags, effectiveRate) : 0;

  return {
    isRepackSelected: true,
    decision: 'GENERATE',
    bagType,
    totalBags,
    hamaliRate: effectiveRate,
    hamaliCharge,
  };
}

export interface RepackingValidationInput {
  isRepackSelected: boolean;
  bagType?: string | null;
  smallBags?: number | '' | null;
  bigBags?: number | '' | null;
  quantity?: number | '' | null;
  bagPrice?: number | '' | null;
  seasonalBagPrice?: number | '' | null;
  monthlyBagPrice?: number | '' | null;
  destinationChamber?: string | null;
  requireChamberWhenRepacking?: boolean;
  requireHybridRates?: boolean;
}

/**
 * Shared validator for Physical Repacking inputs (bag counts, Hybrid rates, destination chamber)
 * used identically by frontend forms and backend handlers.
 */
export function validateRepackingInputs(input: RepackingValidationInput): string | null {
  if (input.destinationChamber !== undefined && input.destinationChamber !== null && input.destinationChamber.trim().length > 0) {
    const chamberRes = chamberTextSchema.safeParse(input.destinationChamber);
    if (!chamberRes.success) {
      return chamberRes.error.issues[0]?.message ?? 'Chamber is required.';
    }
  } else if (input.isRepackSelected && input.requireChamberWhenRepacking) {
    return 'Destination chamber is required when repacking.';
  }

  if (!input.isRepackSelected) return null;

  const isHybrid = isHybridBagCategory(input.bagType);
  if (isHybrid) {
    const qty = input.quantity;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty <= 0) {
      return 'Repacked Hybrid bag count is required and must be greater than zero.';
    }
    if (input.requireHybridRates !== false) {
      const hasRate = hasPositiveHybridRate({
        bagPrice: typeof input.bagPrice === 'number' ? input.bagPrice : undefined,
        seasonalBagPrice: typeof input.seasonalBagPrice === 'number' ? input.seasonalBagPrice : undefined,
        monthlyBagPrice: typeof input.monthlyBagPrice === 'number' ? input.monthlyBagPrice : undefined,
      });
      if (!hasRate) return HYBRID_RATE_REQUIRED_MESSAGE;
    }
    return null;
  }

  const hasBoth = typeof input.smallBags === 'number' && typeof input.bigBags === 'number';
  const s = typeof input.smallBags === 'number' ? input.smallBags : -1;
  const b = typeof input.bigBags === 'number' ? input.bigBags : -1;
  if (!hasBoth || !Number.isInteger(s) || !Number.isInteger(b) || s < 0 || b < 0 || s + b <= 0) {
    return 'Both Repacked Small and Big bag counts are required and must total greater than zero.';
  }
  return null;
}

/** Formats concise display summary for New / Repacked bags box in shared UI. */
export function formatRepackStockLabel(params: {
  isRepackSelected: boolean;
  bagType?: string | null;
  smallBags?: number | '' | null;
  bigBags?: number | '' | null;
  quantity?: number | '' | null;
  nonRepackBags: number;
}): string {
  if (!params.isRepackSelected) {
    return `${params.nonRepackBags} Bags`;
  }
  const bagType = toOperationalBagType(params.bagType);
  const actualBags = resolveRepackedBagCount({
    bagType,
    smallBags: params.smallBags,
    bigBags: params.bigBags,
    quantity: params.quantity,
  });
  if (bagType === 'S/B' && typeof params.smallBags === 'number' && typeof params.bigBags === 'number') {
    return `${actualBags} Bags (${params.smallBags} Small, ${params.bigBags} Big), S/B`;
  }
  return `${actualBags} Bags, ${bagType}`;
}

export const MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE =
  'Cannot merge Hybrid and S/B lots without repacking. Repack one of the lots beforehand or enable Consolidated Repack during Merge.';

export interface MergeLotFamilyParticipant {
  storedBagType?: string | null;
  confirmedBagType?: string | null;
  confirmedCategory?: string | null;
  confirmedSmallBags?: number | '' | null;
  confirmedBigBags?: number | '' | null;
}

export interface MergeBagFamilyCompatibilityResult {
  compatible: boolean;
  hasHybrid: boolean;
  hasSb: boolean;
  hasMixedFamilies: boolean;
  families: OperationalBagType[];
  errorMessage: string | null;
}

/** Resolves effective operational bag-type family ('Hybrid' | 'S/B') for a merge participant. */
export function resolveMergeParticipantBagFamily(participant: MergeLotFamilyParticipant): OperationalBagType {
  const confirmed = participant.confirmedBagType ?? participant.confirmedCategory;
  if (confirmed) return toOperationalBagType(confirmed);
  if (typeof participant.confirmedSmallBags === 'number' || typeof participant.confirmedBigBags === 'number') {
    return 'S/B';
  }
  return toOperationalBagType(participant.storedBagType);
}

/**
 * Enforces bag-type family homogeneity ('Hybrid' vs 'S/B') during Merge without Repacking.
 * Homogeneous lots ('Hybrid' + 'Hybrid' or any 'S'/'B'/'S+B'/'S/B' combination) are allowed;
 * mixing 'Hybrid' with 'S/B' requires either prior repacking or Consolidated Repack (`isRepackSelected: true`).
 */
export function evaluateMergeBagFamilyCompatibility(params: {
  target: MergeLotFamilyParticipant;
  sources: MergeLotFamilyParticipant[];
  isRepackSelected?: boolean;
}): MergeBagFamilyCompatibilityResult {
  const participants = [params.target, ...params.sources];
  const families = participants.map(resolveMergeParticipantBagFamily);
  const hasHybrid = families.includes('Hybrid');
  const hasSb = families.includes('S/B');
  const hasMixedFamilies = hasHybrid && hasSb;
  const compatible = Boolean(params.isRepackSelected) || !hasMixedFamilies;
  return {
    compatible,
    hasHybrid,
    hasSb,
    hasMixedFamilies,
    families,
    errorMessage: compatible ? null : MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE,
  };
}
