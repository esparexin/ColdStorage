import {
  hasPositiveHybridRate,
  HYBRID_RATE_REQUIRED_MESSAGE,
  isHybridBagCategory,
  validateHybridQuantityInput,
  validateRepackingInputs,
  type BagType,
  type OperationalBagType,
  type OutwardBagCategory,
} from '@cold-storage/contracts';

export interface TransferConfirmationParams {
  isUnverified?: boolean;
  remainingBags: number;
  confirmedSmallBags: number | '';
  confirmedBigBags: number | '';
  sourceBagType?: BagType;
  sourceBagCategory?: OutwardBagCategory | BagType | '';
  sourceQuantity?: number | '';
  sourceBagPrice?: number | '';
  sourceSeasonalBagPrice?: number | '';
  sourceMonthlyBagPrice?: number | '';
}

function validateBagReconciliation(s: number, b: number, remaining: number): string | null {
  if (!Number.isInteger(s) || !Number.isInteger(b) || s < 0 || b < 0) {
    return 'Confirmed bag counts must be whole non-negative numbers.';
  }
  if (s + b > remaining) {
    return `Confirmed counts (${s} + ${b}) cannot exceed remaining stock of ${remaining} bags.`;
  }
  if (s + b !== remaining) {
    return `Confirmed counts (${s} + ${b}) must equal stock of ${remaining} bags.`;
  }
  return null;
}

export function validateTransferConfirmation(params: TransferConfirmationParams): string | null {
  const {
    remainingBags,
    confirmedSmallBags,
    confirmedBigBags,
    sourceBagCategory,
    sourceQuantity,
    sourceBagPrice,
    sourceSeasonalBagPrice,
    sourceMonthlyBagPrice,
  } = params;

  if (remainingBags <= 0) {
    return 'Cannot transfer ownership: No stock remaining in this GRN.';
  }

  const effectiveBagType = params.sourceBagType || sourceBagCategory;
  const isHybrid = effectiveBagType ? (effectiveBagType === 'Hybrid' || isHybridBagCategory(effectiveBagType)) : false;

  if (isHybrid) {
    const qty = sourceQuantity !== undefined && sourceQuantity !== null ? sourceQuantity : remainingBags;
    const qtyErr = validateHybridQuantityInput(qty, remainingBags, 'available stock');
    if (qtyErr) return qtyErr;
    if (!hasPositiveHybridRate({ bagPrice: sourceBagPrice, seasonalBagPrice: sourceSeasonalBagPrice, monthlyBagPrice: sourceMonthlyBagPrice })) {
      return HYBRID_RATE_REQUIRED_MESSAGE;
    }
    return null;
  }

  if (typeof confirmedSmallBags !== 'number' || typeof confirmedBigBags !== 'number') {
    return `Confirmed composition required for ${remainingBags} bags. Confirm Small + Big counts.`;
  }
  return validateBagReconciliation(confirmedSmallBags, confirmedBigBags, remainingBags);
}

export function validateTransferStep1(newCustomerId: string, remainingBags: number): string | null {
  if (!newCustomerId) return 'Please select the new customer to transfer ownership to.';
  if (remainingBags <= 0) return 'Cannot transfer ownership: No stock remaining in this GRN.';
  return null;
}

export function validateTransferSubmit(
  newCustomerId: string,
  remainingBags: number,
  reason: string,
  repack?: {
    repackMode: boolean;
    repackBagType: OperationalBagType;
    repackSmall: number | '';
    repackBig: number | '';
    repackQuantity: number | '';
    repackBagPrice?: number | '';
    repackSeasonalBagPrice?: number | '';
    repackMonthlyBagPrice?: number | '';
    destinationChamber?: string;
  },
): string | null {
  if (!newCustomerId) return 'Select the new customer to transfer ownership to.';
  if (remainingBags <= 0) return 'Cannot transfer ownership: No stock remaining in this GRN.';
  if (reason.trim().length < 5) return 'Audit reason must be at least 5 characters.';
  if (repack) {
    return validateRepackingInputs({
      isRepackSelected: repack.repackMode,
      bagType: repack.repackBagType,
      smallBags: repack.repackSmall,
      bigBags: repack.repackBig,
      quantity: repack.repackQuantity,
      bagPrice: repack.repackBagPrice,
      seasonalBagPrice: repack.repackSeasonalBagPrice,
      monthlyBagPrice: repack.repackMonthlyBagPrice,
      destinationChamber: repack.destinationChamber,
      requireChamberWhenRepacking: true,
      requireHybridRates: true,
    });
  }
  return null;
}

