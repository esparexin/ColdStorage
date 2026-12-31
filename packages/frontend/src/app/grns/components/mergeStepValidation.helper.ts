import {
  deriveHybridRateVisibility,
  isHybridBagCategory,
  MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE,
  resolveEffectiveGrnRentType,
  resolveRepackedLockedPeriodKeys,
  validateRepackingInputs,
  validateYearlyHybridRates,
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
  if (targetGrn && !targetGrn.isCompositionVerified && targetConfirmation && targetCurrentRemaining !== undefined) {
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
      const vis = deriveHybridRateVisibility({
        rentType: targetGrn.rentType,
        inwardDate: targetGrn.date,
        deliveryDate: movementDate,
      });
      if (!isHybridBagCategory(targetGrn.bagType)) {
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
      if (targetConfirmation.yearlyHybridRates && movementDate) {
        const yrErr = validateYearlyHybridRates({
          rentType: resolveEffectiveGrnRentType({ rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: movementDate }),
          inwardDate: targetGrn.date, operationalDate: movementDate, completedRentThrough: targetGrn.completedRentThrough,
          completedOnly: true, lockedPeriodKeys: resolveRepackedLockedPeriodKeys(targetGrn),
          hamaliRate: targetGrn.activeHamaliRate ?? targetGrn.hamaliRate ?? 0, yearlyHybridRates: targetConfirmation.yearlyHybridRates,
        });
        if (yrErr) return `Target GRN '${targetGrn.grnNumber}': ${yrErr}`;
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
      if (conf.yearlyHybridRates && movementDate) {
        const yrErr = validateYearlyHybridRates({
          rentType: resolveEffectiveGrnRentType({ rentType: s.rentType, inwardDate: s.date, asOfDate: movementDate }),
          inwardDate: s.date, operationalDate: movementDate, completedRentThrough: s.completedRentThrough,
          completedOnly: true, lockedPeriodKeys: resolveRepackedLockedPeriodKeys(s),
          hamaliRate: s.activeHamaliRate ?? s.hamaliRate ?? 0, yearlyHybridRates: conf.yearlyHybridRates,
        });
        if (yrErr) return `Source GRN '${s.grnNumber}': ${yrErr}`;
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
  hasMixedBagFamilies?: boolean;
}

export function validateMergeSubmit(params: MergeSubmitValidationParams): string | null {
  const {
    selectedSourceIds, reason, isTargetLoanHold, targetGrnNumber,
    destinationChamber, repackMode, repackBagType, isRepackFilled, repackSmall, repackBig,
    repackQuantity, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
    hasMixedBagFamilies,
  } = params;

  if (selectedSourceIds.length === 0) return 'Select at least one source GRN to merge.';
  if (reason.trim().length < 5) return 'Audit reason must be at least 5 characters.';
  if (isTargetLoanHold) return `Target GRN '${targetGrnNumber}' has an active loan hold.`;
  if (!repackMode && hasMixedBagFamilies) return MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE;

  return validateRepackingInputs({
    isRepackSelected: repackMode,
    bagType: repackBagType,
    smallBags: isRepackFilled ? repackSmall : '',
    bigBags: isRepackFilled ? repackBig : '',
    quantity: isRepackFilled ? repackQuantity : '',
    bagPrice: repackBagPrice,
    seasonalBagPrice: repackSeasonalBagPrice,
    monthlyBagPrice: repackMonthlyBagPrice,
    destinationChamber,
    requireChamberWhenRepacking: true,
    requireHybridRates: true,
  });
}

/** Guards WizardStepper navigation so Step 2 bag confirmations cannot be bypassed. */
export function canNavigateMergeStep(params: {
  targetStep: number;
  targetGrnId: string;
  isTargetLoanHold: boolean;
  targetGrn: Grn;
  targetCurrentRemaining: number;
  selectedSourceIds: string[];
  selectedSources: Grn[];
  sourceConfirmations: Record<string, BagConfirmationValue>;
  targetConfirmation?: BagConfirmationValue;
  movementDate: string;
}): boolean {
  if (params.targetStep <= 1) return true;
  if (validateStep2Proceed({ ...params, targetGrnNumber: params.targetGrn.grnNumber }) !== null) return false;
  if (params.targetStep === 2) return true;
  return validateStep3Proceed(params) === null;
}
