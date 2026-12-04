import { isHybridBagCategory, type BagType } from './bags.js';
import type { RentType } from './grn-rent.js';
import { calculateHamaliAmount } from './hamali.js';
import { calculateRentAmount, deriveBagPrice } from './pricing.js';
import { seasonYearForInwardDate } from './rent-extension.js';
import { calculateOutwardSeasonalBreakdown } from './seasonal-periods.js';

export interface RepackPriorStockBillSummary {
  amount: number;
  smallBags: number;
  bigBags: number;
  bagType: BagType;
}

export interface ComputeRepackPriorStockBillInput {
  inwardDate: Date | string;
  movementDate: Date | string;
  effectiveRentType: RentType;
  bagType: BagType;
  oldTotalBags: number;
  oldSmallBags: number;
  oldBigBags: number;
  isHybrid?: boolean;
  seasonalRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  bagPrice?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  hamaliRate: number;
  hamaliAlreadyZero?: boolean;
  excludePeriodKeys?: string[];
  storedRentAmount?: number | null;
  /** Any settlement bill amount already assessed on the same stock prior to or during this step (e.g. del-srt-, del-trf-). */
  alreadyBilledAmount?: number | null;
}

/**
 * Pure SSOT calculation for Bill 1 (`del-rpk-old-`): Old-Bags Rent + Inward Hamali
 * owed on existing stock prior to Repack, net of finalized RentExtension periods
 * and any settlement charges already issued on the lot.
 */
export function computeRepackPriorStockBill(
  params: ComputeRepackPriorStockBillInput,
): RepackPriorStockBillSummary | null {
  const {
    inwardDate,
    movementDate,
    effectiveRentType,
    bagType,
    oldTotalBags,
    oldSmallBags,
    oldBigBags,
    isHybrid = false,
    seasonalRates,
    monthlyRates,
    bagPrice,
    smallBagPrice,
    bigBagPrice,
    hamaliRate,
    hamaliAlreadyZero = false,
    excludePeriodKeys = [],
    storedRentAmount,
    alreadyBilledAmount = 0,
  } = params;

  if (oldTotalBags <= 0) return null;

  const hamaliForOld = hamaliAlreadyZero ? 0 : hamaliRate;
  const effSmall = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? oldTotalBags : oldSmallBags;
  const effBig = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? 0 : oldBigBags;
  let grossOldAmt = 0;

  if (effectiveRentType === 'Monthly') {
    const base = calculateRentAmount({
      rentType: 'Monthly',
      bags: oldTotalBags,
      bagType,
      smallBags: effSmall,
      bigBags: effBig,
      bagPrice: isHybrid ? monthlyRates.small : (bagPrice ?? undefined),
      smallBagPrice: smallBagPrice ?? monthlyRates.small,
      bigBagPrice: bigBagPrice ?? monthlyRates.big,
    });
    const hamaliAmt = hamaliForOld > 0 ? calculateHamaliAmount(oldTotalBags, hamaliForOld) : 0;
    grossOldAmt = Number((base + hamaliAmt).toFixed(2));
  } else {
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate,
      deliveryDate: movementDate,
      smallBags: effSmall,
      bigBags: effBig,
      seasonalRates,
      monthlyRates,
      excludePeriodKeys,
      hamaliRate: hamaliForOld,
    });
    const sameSeason = seasonYearForInwardDate(inwardDate) === seasonYearForInwardDate(movementDate);
    const storedAmt = Number(storedRentAmount ?? 0);
    grossOldAmt = sameSeason && storedAmt > breakdown.totalAmount ? storedAmt : breakdown.totalAmount;
  }

  const netAmt = Number(Math.max(0, grossOldAmt - Math.max(0, Number(alreadyBilledAmount ?? 0))).toFixed(2));
  if (netAmt <= 0) return null;

  return {
    amount: netAmt,
    smallBags: oldSmallBags,
    bigBags: oldBigBags,
    bagType,
  };
}

export interface ComputeRepackedProspectiveRentInput {
  rentType: RentType;
  resultingBagType: BagType;
  newTotalBags: number;
  newSmallBags: number;
  newBigBags: number;
  previousRentAmount?: number | null;
  previousBagsForDerive?: number;
  bagPrice?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  fallbackRates?: { smallRate: number; bigRate: number } | null;
  repackBagPrice?: number | null;
  repackSeasonalBagPrice?: number | null;
  repackMonthlyBagPrice?: number | null;
}

/**
 * Pure SSOT calculation for Updated Prospective Rent Obligation (`grn.rentAmount`)
 * on newly repacked bags across Merge, Sorting & Repacking, and Ownership Transfer.
 */
export function computeRepackedProspectiveRent(
  params: ComputeRepackedProspectiveRentInput,
): number {
  const {
    rentType,
    resultingBagType,
    newTotalBags,
    newSmallBags,
    newBigBags,
    previousRentAmount = 0,
    previousBagsForDerive,
    bagPrice,
    smallBagPrice,
    bigBagPrice,
    fallbackRates,
    repackBagPrice,
    repackSeasonalBagPrice,
    repackMonthlyBagPrice,
  } = params;

  if (newTotalBags <= 0) return 0;

  const isHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const hybridRate = rentType === 'Monthly'
    ? (repackMonthlyBagPrice ?? repackBagPrice ?? repackSeasonalBagPrice ?? bagPrice)
    : (repackSeasonalBagPrice ?? repackBagPrice ?? repackMonthlyBagPrice ?? bagPrice);
  const fallbackHybridRate = hybridRate ?? (fallbackRates ? (fallbackRates.smallRate > 0 ? fallbackRates.smallRate : fallbackRates.bigRate) : null);

  const resolvedSmall = smallBagPrice ?? fallbackRates?.smallRate ?? null;
  const resolvedBig = bigBagPrice ?? fallbackRates?.bigRate ?? null;

  const shouldDerive =
    !isHybrid &&
    bagPrice == null &&
    resolvedSmall == null &&
    resolvedBig == null &&
    typeof previousBagsForDerive === 'number' &&
    previousBagsForDerive > 0 &&
    typeof previousRentAmount === 'number' &&
    previousRentAmount > 0;

  const derivedBagPrice = shouldDerive
    ? deriveBagPrice({
        rentType,
        bags: previousBagsForDerive,
        rentAmount: previousRentAmount,
        smallBagPrice,
        bigBagPrice,
      })
    : null;

  return calculateRentAmount({
    rentType,
    bags: newTotalBags,
    bagType: resultingBagType,
    smallBags: newSmallBags,
    bigBags: newBigBags,
    bagPrice: isHybrid ? (fallbackHybridRate ?? undefined) : (bagPrice ?? derivedBagPrice ?? undefined),
    smallBagPrice: isHybrid ? undefined : (resolvedSmall ?? undefined),
    bigBagPrice: isHybrid ? undefined : (resolvedBig ?? undefined),
    rentAmount: previousRentAmount ?? 0,
  });
}
