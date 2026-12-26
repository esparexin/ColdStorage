import {
  formatDisplayBagType,
  isEligibleCurrentLiveSubscriptionGrn,
  resolveActiveGrnRateType, resolveEffectiveGrnRentType,
  type Commodity,
  type Grn,
} from '@cold-storage/contracts';
import { deriveAutoInheritedBagComposition, type BagConfirmationValue } from './bagConfirmation.helper';
import { resolveTransferRates } from './transferRentRates.helper';

/** Derives target GRN Step 2 display labels, active rent type, and confirmation state. */
export function deriveTargetStep2Summary(params: {
  targetGrn: Grn;
  targetConfirmation?: BagConfirmationValue;
  targetCurrentRemaining: number;
  isTargetHybrid: boolean;
  movementDate: string;
  commodities?: Commodity[];
}) {
  const {
    targetGrn, targetConfirmation, targetCurrentRemaining,
    isTargetHybrid, movementDate, commodities,
  } = params;

  const targetCommodity = commodities?.find((c) => c.id === targetGrn.commodityId);
  const effectiveTargetRentType = resolveEffectiveGrnRentType({
    rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: movementDate,
  });
  const { seasonalRates, monthlyRates } = resolveTransferRates(targetGrn, targetCommodity, movementDate);
  const targetRates = resolveActiveGrnRateType({ rentType: effectiveTargetRentType, asOfDate: movementDate }) === 'Monthly' ? monthlyRates : seasonalRates;

  const isTargetLiveSubscription = isEligibleCurrentLiveSubscriptionGrn({
    inwardDate: targetGrn.date,
    asOfDate: movementDate,
    rentType: targetGrn.rentType,
  });

  const targetDisplayType = formatDisplayBagType({
    bagType: targetGrn.bagType,
    smallBags: targetGrn.smallBags,
    bigBags: targetGrn.bigBags,
    isHybrid: isTargetHybrid,
    isCompositionVerified: targetGrn.isCompositionVerified,
  });

  const isTargetConfirmed =
    isTargetHybrid ||
    Boolean(targetGrn.isCompositionVerified) ||
    (typeof targetConfirmation?.smallBags === 'number' && typeof targetConfirmation?.bigBags === 'number') ||
    (typeof targetConfirmation?.smallBags === 'number' && targetConfirmation.smallBags === targetCurrentRemaining) ||
    (typeof targetConfirmation?.bigBags === 'number' && targetConfirmation.bigBags === targetCurrentRemaining);

  const targetConfirmedSmall = typeof targetConfirmation?.smallBags === 'number'
    ? targetConfirmation.smallBags
    : (targetGrn.smallBags ?? (targetGrn.isCompositionVerified ? targetCurrentRemaining : 0));
  const targetConfirmedBig = typeof targetConfirmation?.bigBags === 'number'
    ? targetConfirmation.bigBags
    : (targetGrn.bigBags ?? 0);

  const confirmedClassificationLabel = isTargetConfirmed
    ? isTargetHybrid
      ? 'Confirmed: Hybrid'
      : targetConfirmedSmall > 0 && targetConfirmedBig > 0
        ? `Confirmed: S/B (${targetConfirmedSmall} Small, ${targetConfirmedBig} Big)`
        : targetConfirmedSmall > 0
          ? `Confirmed: Small (${targetConfirmedSmall} Bags)`
          : `Confirmed: Big (${targetConfirmedBig} Bags)`
    : targetDisplayType;

  return {
    effectiveTargetRentType,
    targetRates,
    isTargetLiveSubscription,
    isTargetConfirmed,
    confirmedClassificationLabel,
  };
}

/** Builds initial per-source, target, and fallback bag confirmation states when entering Step 2. */
export function buildInitialStep2Confirmations(
  targetGrn: Grn,
  selectedSources: Grn[],
  targetCurrentRemaining: number,
  totalSourceBags: number,
) {
  const initialSourceConfirmations: Record<string, BagConfirmationValue> = {};
  for (const s of selectedSources) {
    initialSourceConfirmations[s.id] = deriveAutoInheritedBagComposition([s], s.closingBags ?? s.bags);
  }
  const initialTargetConfirmation = deriveAutoInheritedBagComposition([targetGrn], targetCurrentRemaining);
  const derivedFallback =
    initialSourceConfirmations[selectedSources[0]?.id] ??
    deriveAutoInheritedBagComposition(selectedSources, totalSourceBags);
  return {
    initialSourceConfirmations,
    initialTargetConfirmation,
    derivedFallback,
  };
}
