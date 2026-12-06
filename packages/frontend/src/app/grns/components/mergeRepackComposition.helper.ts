import {
  allocateHybridSplit,
  calculateHamaliAmount,
  evaluateMergeBagFamilyCompatibility,
  isHybridBagCategory,
  resolveCommodityHamaliRate,
  resolveMergedBagType,
  resolveStoredCompositionVerified,
  type Commodity,
  type Grn,
  type OperationalBagType,
} from '@cold-storage/contracts';
import type { BagConfirmationValue } from './bagConfirmation.helper';

export interface RepackCompositionStatusParams {
  targetGrn: Grn;
  selectedSources: Grn[];
  repackMode: boolean;
  repackBagType: OperationalBagType;
  repackQuantity: number | '';
  repackSmall: number | '';
  repackBig: number | '';
}

export interface RepackCompositionStatus {
  isTargetDiff: boolean;
  isTargetVerified: boolean;
  allSourcesVerified: boolean;
  isRepackRequired: boolean;
  isRepackFilled: boolean;
  actualRepackedBags: number;
}

export function deriveRepackCompositionStatus(
  params: RepackCompositionStatusParams,
): RepackCompositionStatus {
  const { targetGrn, selectedSources, repackMode, repackBagType, repackQuantity, repackSmall, repackBig } = params;

  const isTargetDiff =
    (targetGrn.smallBagPrice != null || targetGrn.bigBagPrice != null) &&
    targetGrn.smallBagPrice !== targetGrn.bigBagPrice;

  const isTargetVerified = resolveStoredCompositionVerified({
    isCompositionVerified: targetGrn.isCompositionVerified,
    bagType: targetGrn.bagType,
    bags: targetGrn.bags,
    smallBags: targetGrn.smallBags,
    bigBags: targetGrn.bigBags,
  });

  const allSourcesVerified = selectedSources.every((s) =>
    resolveStoredCompositionVerified({
      isCompositionVerified: s.isCompositionVerified,
      bagType: s.bagType,
      bags: s.bags,
      smallBags: s.smallBags,
      bigBags: s.bigBags,
    }),
  );

  const isRepackRequired =
    repackMode ||
    (selectedSources.length > 0 &&
      (isTargetDiff ||
        selectedSources.some(
          (s) =>
            (s.smallBagPrice != null || s.bigBagPrice != null) &&
            s.smallBagPrice !== s.bigBagPrice,
        )) &&
      (!isTargetVerified || !allSourcesVerified));

  const isRepackFilled =
    repackBagType === 'Hybrid'
      ? typeof repackQuantity === 'number' && Number.isInteger(repackQuantity) && repackQuantity > 0
      : typeof repackSmall === 'number' &&
        typeof repackBig === 'number' &&
        Number.isInteger(repackSmall) &&
        Number.isInteger(repackBig) &&
        repackSmall >= 0 &&
        repackBig >= 0 &&
        repackSmall + repackBig > 0;

  const actualRepackedBags =
    repackMode && isRepackFilled
      ? repackBagType === 'Hybrid'
        ? Number(repackQuantity)
        : Number(repackSmall) + Number(repackBig)
      : 0;

  return {
    isTargetDiff,
    isTargetVerified,
    allSourcesVerified,
    isRepackRequired,
    isRepackFilled,
    actualRepackedBags,
  };
}

export interface MovedAndTargetBagsParams {
  selectedSources: Grn[];
  sourceConfirmations: Record<string, BagConfirmationValue>;
  repackMode: boolean;
  repackBagType: OperationalBagType;
  isRepackFilled: boolean;
  repackSmall: number | '';
  repackBig: number | '';
  repackQuantity: number | '';
  totalSourceBags: number;
  targetCurrentRemaining: number;
  targetBagType?: string | null;
  actualRepackedBags: number;
}

export function deriveMovedAndTargetBags(params: MovedAndTargetBagsParams) {
  const {
    selectedSources, sourceConfirmations, repackMode, repackBagType, isRepackFilled,
    repackSmall, repackBig, repackQuantity, totalSourceBags, targetCurrentRemaining,
    targetBagType, actualRepackedBags,
  } = params;

  const confSmall = selectedSources.reduce((acc, s) => {
    const c = sourceConfirmations[s.id];
    if (c && isHybridBagCategory(c.category)) return acc;
    return acc + (c && typeof c.smallBags === 'number' ? c.smallBags : (s.smallBags ?? (s.closingBags ?? s.bags)));
  }, 0);

  const confBig = selectedSources.reduce((acc, s) => {
    const c = sourceConfirmations[s.id];
    if (c && isHybridBagCategory(c.category)) return acc;
    return acc + (c && typeof c.bigBags === 'number' ? c.bigBags : (s.bigBags ?? 0));
  }, 0);

  const repackedHybridSplit = allocateHybridSplit(
    confSmall,
    confBig,
    typeof repackQuantity === 'number' ? repackQuantity : totalSourceBags,
  );

  const movedSmall =
    repackMode && isRepackFilled
      ? repackBagType === 'Hybrid'
        ? repackedHybridSplit.smallBags
        : Number(repackSmall)
      : confSmall;

  const movedBig =
    repackMode && isRepackFilled
      ? repackBagType === 'Hybrid'
        ? repackedHybridSplit.bigBags
        : Number(repackBig)
      : confBig;

  const addedBagsToTarget = repackMode
    ? isRepackFilled
      ? actualRepackedBags
      : 0
    : totalSourceBags;
  const targetNewRemaining = repackMode
    ? isRepackFilled
      ? actualRepackedBags
      : 0
    : targetCurrentRemaining + addedBagsToTarget;

  const anySourceHybrid = selectedSources.some((s) => isHybridBagCategory(sourceConfirmations[s.id]?.category));
  const effectiveIsHybrid = repackMode
    ? repackBagType === 'Hybrid'
    : anySourceHybrid || isHybridBagCategory(targetBagType);

  return {
    confSmall,
    confBig,
    repackedHybridSplit,
    movedSmall,
    movedBig,
    addedBagsToTarget,
    targetNewRemaining,
    effectiveIsHybrid,
  };
}

/** Derives hamali rate, repack status, moved bags, and resulting bag type for the merge wizard. */
export function deriveMergeWizardMetrics(params: {
  targetGrn: Grn; targetConfirmation?: BagConfirmationValue; selectedSources: Grn[];
  sourceConfirmations: Record<string, BagConfirmationValue>; commodities?: Commodity[];
  repackMode: boolean; repackBagType: OperationalBagType; repackQuantity: number | '';
  repackSmall: number | ''; repackBig: number | ''; totalSourceBags: number; targetCurrentRemaining: number;
}) {
  const {
    targetGrn, targetConfirmation, selectedSources, sourceConfirmations, commodities,
    repackMode, repackBagType, repackQuantity, repackSmall, repackBig, totalSourceBags, targetCurrentRemaining,
  } = params;
  const targetCommodity = commodities?.find((c) => c.id === targetGrn.commodityId);
  const commodityHamaliRate = resolveCommodityHamaliRate(targetCommodity);
  const repackStatus = deriveRepackCompositionStatus({
    targetGrn, selectedSources, repackMode, repackBagType, repackQuantity, repackSmall, repackBig,
  });
  const repackHamaliCharge =
    repackMode && repackStatus.actualRepackedBags > 0 && commodityHamaliRate > 0
      ? calculateHamaliAmount(repackStatus.actualRepackedBags, commodityHamaliRate)
      : 0;
  const movedBags = deriveMovedAndTargetBags({
    selectedSources, sourceConfirmations, repackMode, repackBagType,
    isRepackFilled: repackStatus.isRepackFilled,
    repackSmall, repackBig, repackQuantity, totalSourceBags,
    targetCurrentRemaining, targetBagType: targetGrn.bagType, actualRepackedBags: repackStatus.actualRepackedBags,
  });
  const resultingBagType = resolveMergedBagType({
    targetBagType: targetGrn.bagType,
    sourceBagTypes: movedBags.effectiveIsHybrid ? ['Hybrid'] : selectedSources.map((s) => s.bagType),
    newSmallBags: repackMode ? movedBags.movedSmall : (targetGrn.smallBags ?? 0) + movedBags.movedSmall,
    newBigBags: repackMode ? movedBags.movedBig : (targetGrn.bigBags ?? 0) + movedBags.movedBig,
  });
  const targetUnverified = !(targetGrn.isCompositionVerified || isHybridBagCategory(targetGrn.bagType)) && Boolean(targetConfirmation);
  const targetHasInput = targetUnverified && (isHybridBagCategory(targetConfirmation?.category) || typeof targetConfirmation?.smallBags === 'number' || typeof targetConfirmation?.bigBags === 'number');
  const bagFamilyCompatibility = evaluateMergeBagFamilyCompatibility({
    target: { storedBagType: targetGrn.bagType, confirmedCategory: targetHasInput ? targetConfirmation?.category : undefined },
    sources: selectedSources.map((s) => {
      const sc = sourceConfirmations[s.id];
      const locked = Boolean(s.isCompositionVerified) || isHybridBagCategory(s.bagType) || !sc;
      return { storedBagType: s.bagType, confirmedCategory: locked ? undefined : sc.category, confirmedSmallBags: locked ? undefined : sc.smallBags, confirmedBigBags: locked ? undefined : sc.bigBags };
    }),
    isRepackSelected: repackMode,
  });
  return {
    commodityHamaliRate, ...repackStatus, repackHamaliCharge, ...movedBags, resultingBagType,
    hasMixedBagFamilies: bagFamilyCompatibility.hasMixedFamilies, bagFamilyCompatibility,
  };
}
