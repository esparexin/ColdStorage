import {
  chamberTextSchema,
  deriveHybridRateVisibility,
  hasPositiveHybridRate,
  HYBRID_RATE_REQUIRED_MESSAGE,
  isEligibleCurrentLiveSubscriptionGrn,
  isHybridBagCategory,
  type Grn,
  type OperationalBagType,
} from '@cold-storage/contracts';
import { deriveAutoInheritedBagComposition, type BagConfirmationValue } from './bagConfirmation.helper';

export interface Step2ValidationParams {
  targetGrnId: string;
  isTargetLoanHold: boolean;
  targetGrnNumber: string;
  targetCurrentRemaining: number;
  selectedSourceIds: string[];
}

export function validateStep2Proceed(params: Step2ValidationParams): string | null {
  const { targetGrnId, isTargetLoanHold, targetGrnNumber, targetCurrentRemaining, selectedSourceIds } = params;
  if (!targetGrnId) return 'Please select the surviving target GRN.';
  if (isTargetLoanHold) return `Target GRN '${targetGrnNumber}' has an active loan hold.`;
  if (targetCurrentRemaining <= 0) return `Target GRN '${targetGrnNumber}' has zero remaining stock.`;
  if (selectedSourceIds.length === 0) return 'Please select at least one source GRN to merge.';
  return null;
}

export interface Step3ValidationParams {
  selectedSources: Grn[];
  sourceConfirmations: Record<string, BagConfirmationValue>;
  targetGrn?: Grn;
  targetConfirmation?: BagConfirmationValue;
  targetCurrentRemaining?: number;
  movementDate?: string;
}

export function validateStep3Proceed(params: Step3ValidationParams): string | null {
  const { selectedSources, sourceConfirmations, targetGrn, targetConfirmation, targetCurrentRemaining, movementDate } = params;
  const isTargetLiveSub = Boolean(
    targetGrn && movementDate && isEligibleCurrentLiveSubscriptionGrn({
      inwardDate: targetGrn.date, asOfDate: movementDate, rentType: targetGrn.rentType,
    }),
  );
  if (!isTargetLiveSub && targetGrn && !targetGrn.isCompositionVerified && targetConfirmation && targetCurrentRemaining !== undefined) {
    if (!isHybridBagCategory(targetConfirmation.category)) {
      const tSm = typeof targetConfirmation.smallBags === 'number' ? targetConfirmation.smallBags : 0;
      const tBg = typeof targetConfirmation.bigBags === 'number' ? targetConfirmation.bigBags : 0;
      if (tSm + tBg !== targetCurrentRemaining) {
        return `Target GRN '${targetGrn.grnNumber}': Confirmed Small (${tSm}) and Big (${tBg}) bags must equal ${targetCurrentRemaining} bags.`;
      }
    } else {
      if ((typeof targetConfirmation.quantity === 'number' ? targetConfirmation.quantity : 0) !== targetCurrentRemaining) {
        return `Target GRN '${targetGrn.grnNumber}': Hybrid bags must match ${targetCurrentRemaining} bags.`;
      }
      if (!isTargetLiveSub) {
        const vis = deriveHybridRateVisibility({
          rentType: targetGrn.rentType,
          inwardDate: targetGrn.date,
          deliveryDate: movementDate,
        });
        if (vis.showSeasonalRate && (typeof targetConfirmation.seasonalBagPrice !== 'number' || targetConfirmation.seasonalBagPrice <= 0)) {
          return `Target GRN '${targetGrn.grnNumber}': Seasonal Rate is required and must be greater than 0.`;
        }
        if (vis.showMonthlyRate && (typeof targetConfirmation.monthlyBagPrice !== 'number' || targetConfirmation.monthlyBagPrice <= 0)) {
          return `Target GRN '${targetGrn.grnNumber}': Monthly Rate is required and must be greater than 0.`;
        }
        if (!vis.showSeasonalRate && !vis.showMonthlyRate && (typeof targetConfirmation.bagPrice !== 'number' || targetConfirmation.bagPrice <= 0)) {
          return `Target GRN '${targetGrn.grnNumber}': Bag Price is required and must be greater than 0.`;
        }
      }
    }
  }
  for (const s of selectedSources) {
    const conf = sourceConfirmations[s.id] ?? deriveAutoInheritedBagComposition([s], s.closingBags ?? s.bags);
    const bags = s.closingBags ?? s.bags;
    if (!isHybridBagCategory(conf.category)) {
      const sm = typeof conf.smallBags === 'number' ? conf.smallBags : 0;
      const bg = typeof conf.bigBags === 'number' ? conf.bigBags : 0;
      if (sm + bg !== bags) {
        return `Source GRN '${s.grnNumber}': Confirmed Small (${sm}) and Big (${bg}) bags must equal ${bags} bags.`;
      }
    } else {
      if ((typeof conf.quantity === 'number' ? conf.quantity : 0) !== bags) {
        return `Source GRN '${s.grnNumber}': Hybrid bags must match ${bags} bags.`;
      }
      const vis = deriveHybridRateVisibility({
        rentType: s.rentType,
        inwardDate: s.date,
        deliveryDate: movementDate,
      });
      if (vis.showSeasonalRate && (typeof conf.seasonalBagPrice !== 'number' || conf.seasonalBagPrice <= 0)) {
        return `Source GRN '${s.grnNumber}': Seasonal Rate is required and must be greater than 0.`;
      }
      if (vis.showMonthlyRate && (typeof conf.monthlyBagPrice !== 'number' || conf.monthlyBagPrice <= 0)) {
        return `Source GRN '${s.grnNumber}': Monthly Rate is required and must be greater than 0.`;
      }
      if (!vis.showSeasonalRate && !vis.showMonthlyRate && (typeof conf.bagPrice !== 'number' || conf.bagPrice <= 0)) {
        return `Source GRN '${s.grnNumber}': Bag Price is required and must be greater than 0.`;
      }
    }
  }
  return null;
}

export interface MergeSubmitValidationParams {
  selectedSourceIds: string[];
  reason: string;
  isTargetLoanHold: boolean;
  targetGrnNumber: string;
  destinationChamber?: string;
  repackMode: boolean;
  repackBagType: OperationalBagType;
  isRepackFilled: boolean;
  repackSmall: number | '';
  repackBig: number | '';
  repackQuantity: number | '';
  repackBagPrice: number | '';
  repackSeasonalBagPrice: number | '';
  repackMonthlyBagPrice: number | '';
  totalConsolidatedBags?: number;
  isTargetLiveSubscription?: boolean;
}

export function validateMergeSubmit(params: MergeSubmitValidationParams): string | null {
  const {
    selectedSourceIds, reason, isTargetLoanHold, targetGrnNumber,
    destinationChamber, repackMode, repackBagType, isRepackFilled, repackSmall, repackBig,
    repackQuantity, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
    isTargetLiveSubscription,
  } = params;

  if (selectedSourceIds.length === 0) return 'Select at least one source GRN to merge.';
  if (reason.trim().length < 5) return 'Audit reason must be at least 5 characters.';
  if (isTargetLoanHold) return `Target GRN '${targetGrnNumber}' has an active loan hold.`;

  if (destinationChamber !== undefined && destinationChamber.trim().length > 0) {
    const chamberRes = chamberTextSchema.safeParse(destinationChamber);
    if (!chamberRes.success) {
      return chamberRes.error.issues[0]?.message ?? 'Chamber is required.';
    }
  } else if (repackMode) {
    return 'Destination chamber is required when repacking.';
  }

  if (repackMode) {
    if (repackBagType === 'S/B') {
      if (!isRepackFilled || Number(repackSmall) < 0 || Number(repackBig) < 0 || Number(repackSmall) + Number(repackBig) <= 0) {
        return 'Both Repacked Small and Big bag counts are required and must total greater than zero.';
      }
    } else {
      if (!isRepackFilled || Number(repackQuantity) <= 0) {
        return 'Repacked Hybrid bag count is required and must be greater than zero.';
      }
      if (!isTargetLiveSubscription) {
        const hasRate = hasPositiveHybridRate({
          bagPrice: typeof repackBagPrice === 'number' ? repackBagPrice : undefined,
          seasonalBagPrice: typeof repackSeasonalBagPrice === 'number' ? repackSeasonalBagPrice : undefined,
          monthlyBagPrice: typeof repackMonthlyBagPrice === 'number' ? repackMonthlyBagPrice : undefined,
        });
        if (!hasRate) return HYBRID_RATE_REQUIRED_MESSAGE;
      }
    }
  }

  return null;
}
