import {
  calculateHamaliAmount,
  calculateOutwardSeasonalBreakdown,
  calculateRepackHamaliSummary,
  deriveHybridRateVisibility,
  HYBRID_RATE_REQUIRED_MESSAGE,
  isHybridBagCategory,
  resolveEffectiveGrnRentType,
  resolveEffectiveHamaliRate,
  resolveSeasonalElapsedPeriods,
  resolveUncompletedPeriodKeys,
  toExcludedPeriodKeys,
  toOperationalBagType,
  validateRepackingInputs,
  type BagType,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { resolveInitialHybridTransferRates, resolveTransferRates } from './transferRentRates.helper';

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

export interface SortHybridRateContext {
  rentType?: Grn['rentType'];
  inwardDate?: Date | string;
  requireHybridRates?: boolean;
}

export { clampBagAllocation, clampBagAllocation as clampSortBagAllocation } from '@cold-storage/contracts';

export function validateSortConfirmation(
  fields: Partial<SortConfirmationFields>,
  existingBagType: BagType,
  availableBags: number,
  isCompositionVerified?: boolean,
  rateContext?: SortHybridRateContext,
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
  if (isHybrid && rateContext?.requireHybridRates) {
    const rateErr = validateApplicableHybridRates({
      rentType: rateContext.rentType ?? 'Seasonal',
      inwardDate: rateContext.inwardDate,
      seasonalRate: fields.seasonalBagPrice,
      monthlyRate: fields.monthlyBagPrice,
      bagPrice: fields.bagPrice,
    });
    if (rateErr) return rateErr;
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
  repackSeasonalBagPrice?: number | null;
  repackMonthlyBagPrice?: number | null;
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
    bagPrice: fields.repackBagPrice ?? fields.repackSeasonalBagPrice ?? fields.repackMonthlyBagPrice ?? null,
    seasonalBagPrice: fields.repackSeasonalBagPrice ?? null,
    monthlyBagPrice: fields.repackMonthlyBagPrice ?? null,
    destinationChamber: fields.destinationChamber ?? null,
    requireChamberWhenRepacking: true,
    requireHybridRates: fields.requireHybridRates ?? false,
  });
  if (repackError) return repackError;
  if (fields.resultingBagType === 'Hybrid' && fields.requireHybridRates) {
    const rateErr = validateApplicableHybridRates({
      rentType: fields.rentType ?? 'Seasonal',
      inwardDate: fields.inwardDate,
      seasonalRate: fields.repackSeasonalBagPrice,
      monthlyRate: fields.repackMonthlyBagPrice,
      bagPrice: fields.repackBagPrice,
    });
    if (rateErr) return rateErr;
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

/** Pre-fills Hybrid rates strictly from historical Hybrid GRN fields or active CommodityRates. */
export function resolveSortingHybridPrefill(grn: Grn, commodity?: Commodity | null) {
  const wasHybrid = isHybridBagCategory(grn.bagType);
  return resolveInitialHybridTransferRates(
    {
      bagType: 'Hybrid', rentType: grn.rentType, bagPrice: wasHybrid ? grn.bagPrice : null,
      smallBagPrice: wasHybrid ? grn.smallBagPrice : null, bigBagPrice: wasHybrid ? grn.bigBagPrice : null,
    },
    commodity,
  );
}

/** Checks that visible period-specific Hybrid rates are positive. */
export function validateApplicableHybridRates(params: {
  rentType: Grn['rentType']; inwardDate?: Date | string; seasonalRate?: number | null; monthlyRate?: number | null; bagPrice?: number | null;
}): string | null {
  const vis = deriveHybridRateVisibility({ rentType: params.rentType, inwardDate: params.inwardDate ?? new Date(), deliveryDate: new Date() });
  const effS = (params.seasonalRate && params.seasonalRate > 0 ? params.seasonalRate : null) ?? (params.bagPrice && params.bagPrice > 0 ? params.bagPrice : null);
  const effM = (params.monthlyRate && params.monthlyRate > 0 ? params.monthlyRate : null) ?? (params.bagPrice && params.bagPrice > 0 ? params.bagPrice : null);
  if ((vis.showSeasonalRate && !effS) || (vis.showMonthlyRate && !effM)) return HYBRID_RATE_REQUIRED_MESSAGE;
  return !vis.showSeasonalRate && !vis.showMonthlyRate && !effS && !effM ? HYBRID_RATE_REQUIRED_MESSAGE : null;
}

/** Estimates unpaid historical rent dues for Step 1 using extensions and prior payments. */
export function estimateSortHistoricalDues(params: {
  grn: Grn; commodity?: Commodity | null; rentSummary?: RentSummaryDto | null;
  isHybrid: boolean; smallBags: number; bigBags: number; seasonalRate?: number; monthlyRate?: number;
}): number {
  const { grn, commodity, rentSummary, isHybrid, smallBags, bigBags, seasonalRate, monthlyRate } = params;
  if (!grn.date || smallBags + bigBags <= 0) return rentSummary?.remainingBalance ?? 0;
  const effectiveType = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date });
  const excludeKeys = Array.from(new Set([...resolveUncompletedPeriodKeys(grn.date, new Date()), ...toExcludedPeriodKeys(rentSummary?.extensions ?? [])]));
  const hasCompleted = effectiveType === 'Seasonal'
    ? resolveSeasonalElapsedPeriods(grn.date, new Date()).some((p) => !excludeKeys.includes(p.key))
    : true;
  if (!hasCompleted && (rentSummary?.remainingBalance ?? 0) <= 0) return 0;
  const baseRates = resolveTransferRates(grn, commodity);
  const sRates = isHybrid && seasonalRate && seasonalRate > 0 ? { small: seasonalRate, big: seasonalRate } : baseRates.seasonalRates;
  const mRates = isHybrid && monthlyRate && monthlyRate > 0 ? { small: monthlyRate, big: monthlyRate } : baseRates.monthlyRates;
  const hamaliRate = hasCompleted ? resolveEffectiveHamaliRate(grn.hamaliRate, commodity) : 0;
  const breakdown = calculateOutwardSeasonalBreakdown({
    inwardDate: grn.date, deliveryDate: new Date(), smallBags, bigBags,
    seasonalRates: sRates, monthlyRates: mRates, excludePeriodKeys: excludeKeys, hamaliRate,
  });
  const totalObl = Math.max(rentSummary?.totalDue ?? 0, breakdown.storageRent + breakdown.hamaliAmount);
  return Math.max(0, Number((totalObl - (rentSummary?.totalPaid ?? 0)).toFixed(2)));
}
