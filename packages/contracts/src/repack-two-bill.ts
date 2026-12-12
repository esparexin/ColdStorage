import { isHybridBagCategory, type BagType } from './bags.js';
import type { RentType } from './grn-rent.js';
import { calculateHamaliAmount, deriveNetStorageRate } from './hamali.js';
import { resolveUncompletedPeriodKeys } from './merge-periods.js';
import { calculateBoundaryMonthlySubscription } from './monthly-boundary-pricing.js';
import { calculateMonthlyElapsedCycles, calculateRentAmount, deriveBagPrice } from './pricing.js';
import { calculateOutwardSeasonalBreakdown } from './seasonal-periods.js';

export interface RepackPriorStockBillSummary {
  amount: number;
  netRentAmount: number;
  hamaliAmount: number;
  hamaliBags: number;
  hamaliRate: number;
  smallBags: number;
  bigBags: number;
  bagType: BagType;
}

export interface ComputeRepackPriorStockBillInput {
  inwardDate: Date | string; movementDate: Date | string; effectiveRentType: RentType; bagType: BagType;
  oldTotalBags: number; oldSmallBags: number; oldBigBags: number; isHybrid?: boolean;
  seasonalRates: { small: number; big: number }; monthlyRates: { small: number; big: number };
  bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null;
  hamaliRate: number; hamaliAlreadyZero?: boolean; excludePeriodKeys?: string[];
  storedRentAmount?: number | null;
  alreadyBilledAmount?: number | null;
  alreadyBilledHamali?: number | null;
}

/** Settles ONLY completed subscription periods (₹0 when none completed) plus unbilled historical Hamali. */
export function computeRepackPriorStockBill(params: ComputeRepackPriorStockBillInput): RepackPriorStockBillSummary | null {
  const {
    inwardDate, movementDate, effectiveRentType, bagType, oldTotalBags, oldSmallBags, oldBigBags,
    isHybrid = false, seasonalRates, monthlyRates, bagPrice, smallBagPrice, bigBagPrice,
    hamaliRate, excludePeriodKeys = [], alreadyBilledAmount = 0,
  } = params;
  if (oldTotalBags <= 0) return null;

  const hamaliForOld = Math.max(0, Number(hamaliRate ?? 0));
  const effSmall = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? oldTotalBags : oldSmallBags;
  const effBig = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? 0 : oldBigBags;

  let completedNetRent = 0;
  if (effectiveRentType === 'Monthly') {
    const completedMonths = Math.max(0, calculateMonthlyElapsedCycles(inwardDate, movementDate) - 1);
    if (completedMonths > 0) {
      const { totalRent: completedInclusive } = calculateBoundaryMonthlySubscription({
        inwardDate, deliveryDate: movementDate, cycleCountOverride: completedMonths,
        bagType, bagCategory: isHybrid ? 'Hybrid' : undefined,
        smallBags: effSmall, bigBags: effBig, totalBags: oldTotalBags,
        cycle0Rates: {
          small: smallBagPrice ?? monthlyRates.small,
          big: bigBagPrice ?? monthlyRates.big,
          single: isHybrid ? monthlyRates.small : (bagPrice ?? undefined),
        },
        hamaliRate: hamaliForOld,
        hamaliAlreadySettled: true,
      });
      completedNetRent = completedInclusive;
    }
  } else {
    const uncompletedKeys = resolveUncompletedPeriodKeys(inwardDate, movementDate);
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate, deliveryDate: movementDate, smallBags: effSmall, bigBags: effBig,
      seasonalRates, monthlyRates, excludePeriodKeys: Array.from(new Set([...excludePeriodKeys, ...uncompletedKeys])),
      hamaliRate: hamaliForOld, hamaliAlreadySettled: true,
    });
    completedNetRent = breakdown.netStorageRent ?? 0;
  }
  const priorRent = Math.max(0, (alreadyBilledAmount ?? 0) - (params.alreadyBilledHamali ?? 0));
  const netRentAmount = Number(Math.max(0, completedNetRent - priorRent).toFixed(2));
  if (!netRentAmount) return null;
  return {
    amount: netRentAmount, netRentAmount, hamaliAmount: 0,
    hamaliBags: 0, hamaliRate: 0, smallBags: oldSmallBags, bigBags: oldBigBags, bagType,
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
  hamaliRate?: number | null;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  priorActiveDeliveredRent?: number | null;
}

/**
 * Pure SSOT calculation for Updated Prospective Rent Obligation (`grn.rentAmount`)
 * on newly repacked bags: uses net rates when new bags' Hamali is billed immediately
 * (`GENERATE`) and configured inclusive rates when deferred (`DEFER`).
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
    hamaliRate,
    priorActiveDeliveredRent = 0,
  } = params;

  if (newTotalBags <= 0) return Number(Math.max(0, Number(priorActiveDeliveredRent ?? 0)).toFixed(2));

  const isHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const hybridRate = rentType === 'Monthly'
    ? (repackMonthlyBagPrice ?? repackBagPrice ?? repackSeasonalBagPrice ?? bagPrice)
    : (repackSeasonalBagPrice ?? repackBagPrice ?? repackMonthlyBagPrice ?? bagPrice);
  const fallbackHybridRate = hybridRate ?? null;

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

  const deductPerBagForSeasonal = rentType !== 'Monthly' && typeof hamaliRate === 'number' && hamaliRate > 0;
  const deductOneTimeMonthly = rentType === 'Monthly' && typeof hamaliRate === 'number' && hamaliRate > 0;
  const effFlat = isHybrid
    ? (fallbackHybridRate != null ? (deductPerBagForSeasonal ? deriveNetStorageRate(fallbackHybridRate, hamaliRate) : fallbackHybridRate) : undefined)
    : (bagPrice ?? derivedBagPrice) != null
      ? (deductPerBagForSeasonal ? deriveNetStorageRate((bagPrice ?? derivedBagPrice) as number, hamaliRate) : (bagPrice ?? derivedBagPrice) as number)
      : undefined;
  const effSmall = !isHybrid && resolvedSmall != null ? (deductPerBagForSeasonal ? deriveNetStorageRate(resolvedSmall, hamaliRate) : resolvedSmall) : undefined;
  const effBig = !isHybrid && resolvedBig != null ? (deductPerBagForSeasonal ? deriveNetStorageRate(resolvedBig, hamaliRate) : resolvedBig) : undefined;

  const grossActiveRent = calculateRentAmount({
    rentType,
    bags: newTotalBags,
    bagType: resultingBagType,
    smallBags: newSmallBags,
    bigBags: newBigBags,
    bagPrice: effFlat,
    smallBagPrice: effSmall,
    bigBagPrice: effBig,
    rentAmount: previousRentAmount ?? 0,
  });
  const activeBagsRent = deductOneTimeMonthly
    ? Number(Math.max(0, grossActiveRent - calculateHamaliAmount(newTotalBags, hamaliRate as number)).toFixed(2))
    : grossActiveRent;
  return Number((activeBagsRent + Math.max(0, Number(priorActiveDeliveredRent ?? 0))).toFixed(2));
}
