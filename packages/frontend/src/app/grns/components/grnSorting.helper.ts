import {
  calculateRepackHamaliSummary,
  toOperationalBagType,
  validateRepackingInputs,
  type BagType,
  type Grn,
  type OperationalBagType,
} from '@cold-storage/contracts';

export interface SortConfirmationFields {
  confirmedBagType: OperationalBagType;
  confirmedBags: number;
  confirmedSmallBags?: number | null;
  confirmedBigBags?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  bagPrice?: number | null;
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
    const sb = fields.confirmedSmallBags;
    const bb = fields.confirmedBigBags;
    if (sb == null || isNaN(sb) || !Number.isInteger(sb) || sb < 0) return 'Confirmed small bags must be a non-negative whole number.';
    if (bb == null || isNaN(bb) || !Number.isInteger(bb) || bb < 0) return 'Confirmed big bags must be a non-negative whole number.';
    if (sb + bb !== availableBags) return `Sum of small and big bags (${sb + bb}) must match available stock (${availableBags}).`;
  } else {
    const tot = fields.confirmedBags;
    if (tot === undefined || tot === null || isNaN(tot)) return 'Please enter the number of bags to confirm.';
    if (!Number.isInteger(tot) || tot <= 0) return 'Confirmed bags must be a positive whole number.';
    if (tot !== availableBags) return `Confirmed bags (${tot}) must match available stock (${availableBags}).`;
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
  repackBagPrice?: number | null;
  rentType?: Grn['rentType'];
  inwardDate?: Date | string;
  requireHybridRates?: boolean;
  referenceWeight?: number | null;
  remarks: string;
}

export function validateRepackOperation(
  fields: Partial<RepackFields>,
): string | null {
  if (!fields.resultingBagType) {
    return 'Please select the resulting bag type.';
  }
  const repackError = validateRepackingInputs({
    isRepackSelected: true,
    bagType: fields.resultingBagType,
    smallBags: fields.repackedSmallBags ?? null,
    bigBags: fields.repackedBigBags ?? null,
    quantity: fields.repackedQuantity ?? null,
    bagPrice: fields.repackBagPrice,
    destinationChamber: fields.destinationChamber ?? null,
    requireChamberWhenRepacking: true,
    requireHybridRates: fields.requireHybridRates ?? false,
  });
  if (repackError) return repackError;
  if (!fields.remarks || fields.remarks.trim().length < 3) {
    return 'Remarks (minimum 3 characters) are required for the repacking audit record.';
  }
  return null;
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
  const parsedRate = Number(laborRate);
  const effectiveRate = isCustomerAgreed && Number.isFinite(parsedRate) && parsedRate >= 0 ? parsedRate : 0;
  const summary = calculateRepackHamaliSummary({
    isRepackSelected: isCustomerAgreed,
    bagType: 'S/B',
    smallBags: totalRepacked,
    bigBags: 0,
    hamaliRate: effectiveRate,
  });
  return {
    parsedLaborRate: summary.hamaliRate,
    sortingLaborCharge: summary.hamaliCharge,
    totalServiceCharge: summary.hamaliCharge,
  };
}
