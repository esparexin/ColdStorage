import {
  allocateHybridSplit,
  evaluateMergeBagFamilyCompatibility,
  hasHybridAgreement, hasPositiveHybridRate,
  isHybridBagCategory,
  resolveStoredCompositionVerified,
  validateHybridQuantityInput,
  type BagType,
  type OutwardBagCategory,
  type SourceBagConfirmation,
} from '@cold-storage/contracts';
import type { MergeSourceGrn } from './merge-grn.helper.js';
import { assertMergeDateAndSeasonCompatibility } from '../merge-persistence.helper.js';

export interface TargetConfirmationValidationInput {
  smallBags?: number | null; bigBags?: number | null; bagType?: BagType | null; bagCategory?: OutwardBagCategory | null;
  quantity?: number | null; bagPrice?: number | null; seasonalBagPrice?: number | null; monthlyBagPrice?: number | null;
  currentBags?: number; currentSmallBags?: number; currentBigBags?: number;
}
export interface ValidateMergeRepackedParams {
  targetGrn: {
    bagType: BagType; bags: number; smallBags: number; bigBags: number;
    bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null; date: Date;
    grnNumber: string; isCompositionVerified?: boolean | null; rentType?: string | null;
  };
  sourceGrns: MergeSourceGrn[];
  repackedSmallBags?: number | null; repackedBigBags?: number | null; repackedBagCount?: number | null;
  sourceBagType?: BagType | null; sourceBagCategory?: OutwardBagCategory | null; sourceQuantity?: number | null;
  sourceBagPrice?: number | null; sourceSeasonalBagPrice?: number | null; sourceMonthlyBagPrice?: number | null;
  repackBagPrice?: number | null; repackSeasonalBagPrice?: number | null; repackMonthlyBagPrice?: number | null;
  totalMovedBags: number; defaultSmallMoved?: number; defaultBigMoved?: number;
  movementDate: Date; isRepackSelected?: boolean;
  targetConfirmation?: TargetConfirmationValidationInput;
  sourceConfirmations?: Record<string, SourceBagConfirmation> | null;
}

export interface ValidatedMergeRepackedResult {
  smallMoved: number; bigMoved: number; actualMovedBags: number;
  repackVariance: number; repackSourceBags: number; explicitConfirmation: boolean;
}

export function validateMergeRepackedCounts(params: ValidateMergeRepackedParams): ValidatedMergeRepackedResult {
  const { targetGrn, sourceGrns, repackedSmallBags, repackedBigBags, totalMovedBags, movementDate } = params;
  const { sourceBagType, sourceBagCategory, sourceQuantity, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice } = params;
  const effectiveCategory = sourceBagType ?? sourceBagCategory;

  // 1-2. Merge date ordering and seasonal compatibility
  assertMergeDateAndSeasonCompatibility(movementDate, targetGrn, sourceGrns);

  // 3. Validate unverified composition explicitly for BOTH Target GRN and Source GRNs.
  const tConf = params.targetConfirmation;
  const targetCurrentTotal = tConf?.currentBags ?? targetGrn.bags;
  const isTargetHybridConf = tConf?.bagType === 'Hybrid' || isHybridBagCategory(tConf?.bagCategory);
  const hasExplicitTargetSplit = tConf?.smallBags != null && tConf?.bigBags != null;
  if (hasExplicitTargetSplit) {
    const tS = tConf.smallBags as number;
    const tB = tConf.bigBags as number;
    if (tS < 0 || tB < 0 || !Number.isInteger(tS) || !Number.isInteger(tB) || tS + tB !== targetCurrentTotal) {
      throw new Error(`Target GRN '${targetGrn.grnNumber}': Confirmed Small (${tS}) and Big (${tB}) bags must equal ${targetCurrentTotal} bags`);
    }
  } else if (isTargetHybridConf) {
    if (validateHybridQuantityInput(tConf?.quantity, targetCurrentTotal)) {
      throw new Error(`Target GRN '${targetGrn.grnNumber}': Confirmed Hybrid quantity must match ${targetCurrentTotal} bags`);
    }
    if (!hasHybridAgreement(targetGrn) && !hasPositiveHybridRate({ bagPrice: tConf?.bagPrice, seasonalBagPrice: tConf?.seasonalBagPrice, monthlyBagPrice: tConf?.monthlyBagPrice })) {
      throw new Error(`Target GRN '${targetGrn.grnNumber}': Confirmed Hybrid lots require a positive per-bag rate`);
    }
  }
  const isTargetVerified = resolveStoredCompositionVerified(targetGrn) || hasExplicitTargetSplit || isTargetHybridConf;
  const hasUnverifiedSource = sourceGrns.some((s) => !resolveStoredCompositionVerified({
    isCompositionVerified: (s as unknown as Record<string, unknown>).isCompositionVerified as boolean | null ?? null,
    bagType: s.bagType, bags: s.bags, smallBags: s.smallBags, bigBags: s.bigBags,
  }));
  const isTargetRepackExempt = Boolean(params.isRepackSelected && ((repackedSmallBags != null && repackedBigBags != null) || (effectiveCategory != null && isHybridBagCategory(effectiveCategory))));
  const requiresComposition = (!isTargetVerified && !isTargetRepackExempt) || hasUnverifiedSource;

  if (requiresComposition && (repackedSmallBags == null || repackedBigBags == null) && !(effectiveCategory != null && (effectiveCategory === 'Hybrid' || isHybridBagCategory(effectiveCategory)))) {
    throw new Error(
      'Confirmed small and big bag counts are required when merging lots with unverified composition',
    );
  }

  let smallMoved = 0;
  let bigMoved = 0;
  let actualMovedBags: number;

  if (effectiveCategory === 'Small' || effectiveCategory === 'Big' || effectiveCategory === 'S' || effectiveCategory === 'B') {
    // No separate single-type options: Small-only and Big-only are expressed
    // through the Small & Big split with 0 on the unused side (outward parity).
    throw new Error('Small-only and Big-only confirmation uses the Small & Big split (enter 0 for the unused side)');
  }

  if (effectiveCategory != null && (effectiveCategory === 'Hybrid' || isHybridBagCategory(effectiveCategory))) {
    // Hybrid-family confirmation (Hybrid, Mixed, Modern…): quantity plus
    // informational rates, mirroring outward Hybrid validation. Rates never
    // feed rent; the split below serves ledger accounting only.
    if (!params.isRepackSelected) {
      const qtyErr = validateHybridQuantityInput(sourceQuantity, totalMovedBags, 'total moved stock');
      if (qtyErr) {
        if (qtyErr.includes('must match')) {
          throw new Error(`Confirmed Hybrid quantity (${sourceQuantity}) must match total moved stock of ${totalMovedBags} bags`);
        }
        throw new Error('Confirmed Hybrid quantity must be a positive whole number');
      }
      actualMovedBags = totalMovedBags;
    } else {
      const hybridQty = params.repackedBagCount ?? sourceQuantity;
      if (typeof hybridQty !== 'number' || !Number.isInteger(hybridQty) || hybridQty <= 0) {
        throw new Error('Repacked Hybrid bag count must be a positive whole number');
      }
      actualMovedBags = hybridQty;
    }
    if (!(hasHybridAgreement(targetGrn) && sourceGrns.every(hasHybridAgreement)) && !hasPositiveHybridRate({
      bagPrice: params.repackBagPrice ?? sourceBagPrice,
      seasonalBagPrice: params.repackSeasonalBagPrice ?? sourceSeasonalBagPrice,
      monthlyBagPrice: params.repackMonthlyBagPrice ?? sourceMonthlyBagPrice,
    })) {
      throw new Error('Confirmed Hybrid lots require a per-bag rate (Each Bag Price, or Seasonal/Monthly rates)');
    }
    const ledSmall = params.defaultSmallMoved ?? sourceGrns.reduce((acc, s) => acc + (s.smallBags ?? 0), 0);
    const ledBig = params.defaultBigMoved ?? sourceGrns.reduce((acc, s) => acc + (s.bigBags ?? 0), 0);
    // Shared outward allocator: fill Small first, remainder to Big.
    const split = allocateHybridSplit(ledSmall, ledBig, actualMovedBags);
    smallMoved = split.smallBags;
    bigMoved = split.bigBags;
  } else if (repackedSmallBags != null && repackedBigBags != null) {
    if (repackedSmallBags < 0 || repackedBigBags < 0) {
      throw new Error('Bag counts cannot be negative');
    }
    if (!Number.isInteger(repackedSmallBags) || !Number.isInteger(repackedBigBags)) {
      throw new Error('Repacked bag counts must be whole numbers');
    }
    actualMovedBags = repackedSmallBags + repackedBigBags;
    if (actualMovedBags <= 0) {
      throw new Error('Confirmed repacked bag counts must be greater than zero');
    }
    if (!params.isRepackSelected && actualMovedBags > totalMovedBags) {
      throw new Error(`Confirmed outward bag quantity (${actualMovedBags}) cannot exceed Total Bags (${totalMovedBags})`);
    }
    if (!params.isRepackSelected && actualMovedBags !== totalMovedBags) {
      throw new Error(`Confirmed Small (${repackedSmallBags}) and Big (${repackedBigBags}) bags must equal Total Bags (${totalMovedBags})`);
    }
    // Decoupled from previous counts: operator confirms physical resulting counts
    smallMoved = repackedSmallBags;
    bigMoved = repackedBigBags;
  } else {
    smallMoved = params.defaultSmallMoved ?? sourceGrns.reduce((acc, s) => acc + (s.smallBags ?? 0), 0);
    bigMoved = params.defaultBigMoved ?? sourceGrns.reduce((acc, s) => acc + (s.bigBags ?? 0), 0);
    actualMovedBags = totalMovedBags;
  }

  // Final repacked counts are authoritative; variance bags are never billed or tracked separately.
  const repackVariance = params.isRepackSelected ? 0 : actualMovedBags - totalMovedBags;
  const compat = evaluateMergeBagFamilyCompatibility({
    target: {
      storedBagType: targetGrn.bagType, confirmedBagType: tConf?.bagType,
      confirmedCategory: tConf?.bagCategory, confirmedSmallBags: tConf?.smallBags, confirmedBigBags: tConf?.bigBags,
    },
    sources: sourceGrns.map((s) => {
      const sc = params.sourceConfirmations?.[s.id];
      const single = !params.isRepackSelected && sourceGrns.length === 1;
      return {
        storedBagType: s.bagType,
        confirmedBagType: sc?.bagType ?? (single ? sourceBagType : null),
        confirmedCategory: sc?.category ?? (single ? sourceBagCategory : null),
        confirmedSmallBags: sc?.smallBags ?? (single ? repackedSmallBags : null),
        confirmedBigBags: sc?.bigBags ?? (single ? repackedBigBags : null),
      };
    }),
    isRepackSelected: params.isRepackSelected,
  });
  if (!compat.compatible && compat.errorMessage) throw new Error(compat.errorMessage);

  // 4. Final bag totals reconciliation check
  const isRepack = Boolean(params.isRepackSelected);
  const verifiedTargetSmall = tConf?.currentSmallBags ?? targetGrn.smallBags;
  const verifiedTargetBig = tConf?.currentBigBags ?? targetGrn.bigBags;
  const isHybridTarget = isTargetHybridConf || (isHybridBagCategory(targetGrn.bagType) && verifiedTargetSmall + verifiedTargetBig !== targetCurrentTotal);
  const baseTargetSmall = isRepack ? 0 : (tConf?.smallBags ?? (isHybridTarget ? targetCurrentTotal : (targetGrn.isCompositionVerified ? verifiedTargetSmall : targetGrn.bags)));
  const baseTargetBig = isRepack ? 0 : (tConf?.bigBags ?? (isHybridTarget ? 0 : (targetGrn.isCompositionVerified ? verifiedTargetBig : 0)));
  const finalSmall = baseTargetSmall + smallMoved;
  const finalBig = baseTargetBig + bigMoved;
  const finalTotal = isRepack ? actualMovedBags : targetCurrentTotal + actualMovedBags;

  if (finalSmall < 0 || finalBig < 0 || finalSmall + finalBig !== finalTotal) {
    throw new Error(`Final bag totals failed reconciliation: ${finalSmall}S + ${finalBig}B does not equal ${finalTotal} total bags`);
  }

  const explicitConfirmation =
    Boolean(hasExplicitTargetSplit || isTargetHybridConf) ||
    (effectiveCategory != null && (effectiveCategory === 'Hybrid' || isHybridBagCategory(effectiveCategory))) ||
    (repackedSmallBags != null && repackedBigBags != null);
  return { smallMoved, bigMoved, actualMovedBags, repackVariance, repackSourceBags: totalMovedBags, explicitConfirmation };
}

