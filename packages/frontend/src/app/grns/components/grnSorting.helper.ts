import {
  calculateHamaliAmount,
  chamberTextSchema,
  toOperationalBagType,
  type BagType,
  type OperationalBagType,
} from '@cold-storage/contracts';

export interface SortConfirmationFields {
  confirmedBagType: OperationalBagType;
  confirmedBags: number;
  confirmedSmallBags?: number | null;
  confirmedBigBags?: number | null;
  totalBagsWeight?: number | null;
  paymentMode?: 'Cash' | 'UPI' | string;
  paymentNotes?: string;
}

export { clampBagAllocation, clampBagAllocation as clampSortBagAllocation } from '@cold-storage/contracts';

export function validateSortConfirmation(
  fields: Partial<SortConfirmationFields>,
  existingBagType: BagType,
  availableBags: number,
  isCompositionVerified?: boolean,
): string | null {
  if (!fields.confirmedBagType) {
    return 'Please confirm the bag type.';
  }
  const isVerified = isCompositionVerified ?? true;
  const expectedOperational = toOperationalBagType(existingBagType);
  if (isVerified && fields.confirmedBagType !== expectedOperational) {
    return `Confirmed bag type (${fields.confirmedBagType}) does not match existing bag type (${existingBagType}).`;
  }
  const isHybrid = fields.confirmedBagType === 'Hybrid';
  const hasSplit = fields.confirmedSmallBags != null || fields.confirmedBigBags != null;
  if (!isHybrid && (hasSplit || !isVerified)) {
    if (
      fields.confirmedSmallBags == null ||
      isNaN(fields.confirmedSmallBags) ||
      !Number.isInteger(fields.confirmedSmallBags) ||
      fields.confirmedSmallBags < 0
    ) {
      return 'Confirmed small bags must be a non-negative whole number.';
    }
    if (
      fields.confirmedBigBags == null ||
      isNaN(fields.confirmedBigBags) ||
      !Number.isInteger(fields.confirmedBigBags) ||
      fields.confirmedBigBags < 0
    ) {
      return 'Confirmed big bags must be a non-negative whole number.';
    }
    const sum = fields.confirmedSmallBags + fields.confirmedBigBags;
    if (sum !== availableBags) {
      return `Sum of small and big bags (${sum}) must match available stock (${availableBags}).`;
    }
  } else {
    if (fields.confirmedBags === undefined || fields.confirmedBags === null || isNaN(fields.confirmedBags)) {
      return 'Please enter the number of bags to confirm.';
    }
    if (!Number.isInteger(fields.confirmedBags) || fields.confirmedBags <= 0) {
      return 'Confirmed bags must be a positive whole number.';
    }
    if (fields.confirmedBags !== availableBags) {
      return `Confirmed bags (${fields.confirmedBags}) must match available stock (${availableBags}).`;
    }
  }
  if (fields.totalBagsWeight !== undefined && fields.totalBagsWeight !== null) {
    if (isNaN(fields.totalBagsWeight) || fields.totalBagsWeight <= 0) {
      return 'Total weight must be a positive number if provided.';
    }
  }
  return null;
}

export interface RepackFields {
  resultingBagType: OperationalBagType;
  destinationChamber?: string | null;
  repackedSmallBags?: number | null;
  repackedBigBags?: number | null;
  repackedQuantity?: number | null;
  referenceWeight?: number | null;
  remarks: string;
}

export function validateRepackOperation(
  fields: Partial<RepackFields>,
  originalBags?: number,
  confirmedComposition?: {
    bagType?: OperationalBagType;
    smallBags?: number;
    bigBags?: number;
  },
): string | null {
  if (!fields.resultingBagType) {
    return 'Please select the resulting bag type.';
  }
  if (confirmedComposition?.bagType && fields.resultingBagType !== confirmedComposition.bagType) {
    return 'Resulting bag type must match confirmed stock.';
  }
  if (!fields.destinationChamber || !fields.destinationChamber.trim()) {
    return 'Chamber is required';
  }
  const chamberResult = chamberTextSchema.safeParse(fields.destinationChamber.trim());
  if (!chamberResult.success) {
    return chamberResult.error.issues[0]?.message ?? 'Chamber is required';
  }
  const isHybrid = fields.resultingBagType === 'Hybrid';
  const totalRepacked = isHybrid
    ? (fields.repackedQuantity ?? 0)
    : (fields.repackedSmallBags ?? 0) + (fields.repackedBigBags ?? 0);

  if (totalRepacked <= 0) {
    return 'Repacked bag count must be greater than zero.';
  }

  if (typeof originalBags === 'number' && totalRepacked !== originalBags) {
    return `Repacked total bags (${totalRepacked}) must equal original stock (${originalBags}). Exact 1:1 bag quantity preservation is required.`;
  }

  if (isHybrid) {
    if (fields.repackedQuantity == null || isNaN(fields.repackedQuantity) || !Number.isInteger(fields.repackedQuantity) || fields.repackedQuantity <= 0) {
      return 'Repacked hybrid quantity must be a positive whole number greater than zero.';
    }
  } else {
    if (
      fields.repackedSmallBags == null ||
      fields.repackedBigBags == null ||
      isNaN(fields.repackedSmallBags) ||
      isNaN(fields.repackedBigBags) ||
      !Number.isInteger(fields.repackedSmallBags) ||
      !Number.isInteger(fields.repackedBigBags) ||
      fields.repackedSmallBags < 0 ||
      fields.repackedBigBags < 0
    ) {
      return 'Repacked small and big bags must be non-negative whole numbers.';
    }
    if (confirmedComposition?.smallBags != null && fields.repackedSmallBags !== confirmedComposition.smallBags) {
      return 'Repacked small bags must equal confirmed small bags. Composition alteration is not permitted.';
    }
    if (confirmedComposition?.bigBags != null && fields.repackedBigBags !== confirmedComposition.bigBags) {
      return 'Repacked big bags must equal confirmed big bags. Composition alteration is not permitted.';
    }
  }

  if (!fields.remarks || fields.remarks.trim().length < 3) {
    return 'Remarks (minimum 3 characters) are required for the repacking audit record.';
  }

  return null;
}

export function computeHamaliCharge(bags: number, rate?: number | null): number {
  return calculateHamaliAmount(bags, rate);
}

export function computeSortStep1Values(params: {
  isHybrid: boolean;
  confirmedSmallBags: string;
  confirmedBigBags: string;
  totalWeight: string;
  availableBags: number;
}) {
  const { isHybrid, confirmedSmallBags, confirmedBigBags, totalWeight, availableBags } = params;
  const parsedSmall = isHybrid ? null : Number(confirmedSmallBags);
  const parsedBig = isHybrid ? null : Number(confirmedBigBags);
  const parsedBags = isHybrid ? availableBags : (parsedSmall ?? 0) + (parsedBig ?? 0);
  const parsedWeight = totalWeight.trim() ? Number(totalWeight) : null;

  const isSmallValid = isHybrid || (confirmedSmallBags !== '' && parsedSmall !== null && !isNaN(parsedSmall) && Number.isInteger(parsedSmall) && parsedSmall >= 0);
  const isBigValid = isHybrid || (confirmedBigBags !== '' && parsedBig !== null && !isNaN(parsedBig) && Number.isInteger(parsedBig) && parsedBig >= 0);
  const sumMatchesStock = isHybrid || parsedBags === availableBags;
  const isFormValid = isHybrid ? true : (isSmallValid && isBigValid && sumMatchesStock);
  const liveMismatchNotice =
    !isHybrid && confirmedSmallBags !== '' && confirmedBigBags !== '' && !sumMatchesStock
      ? `Sum of small (${parsedSmall ?? 0}) and big (${parsedBig ?? 0}) bags (${parsedBags}) must match available stock (${availableBags}).`
      : null;

  return { parsedSmall, parsedBig, parsedBags, parsedWeight, isFormValid, liveMismatchNotice };
}

export function computeRepackCharges(
  isCustomerAgreed: boolean,
  laborRate: string,
  totalRepacked: number,
) {
  const parsedLaborRate = isCustomerAgreed ? (Number(laborRate) || 0) : 0;
  const sortingLaborCharge = isCustomerAgreed && parsedLaborRate > 0 ? totalRepacked * parsedLaborRate : 0;
  return { parsedLaborRate, sortingLaborCharge, totalServiceCharge: sortingLaborCharge };
}
