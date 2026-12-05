import { isHybridBagCategory, type BagType } from './bags.js';
import type { RentType } from './grn-rent.js';
import { calculateHamaliAmount, deriveNetStorageRate } from './hamali.js';
import { resolveUncompletedPeriodKeys } from './merge-periods.js';
import { calculateBoundaryMonthlySubscription } from './monthly-boundary-pricing.js';
import { calculateMonthlyElapsedCycles, calculateRentAmount, deriveBagPrice } from './pricing.js';
import { seasonYearForInwardDate } from './rent-extension.js';
import { calculateOutwardSeasonalBreakdown, resolveSeasonalElapsedPeriods } from './seasonal-periods.js';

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
    hamaliRate, hamaliAlreadyZero = false, excludePeriodKeys = [], alreadyBilledAmount = 0, alreadyBilledHamali = 0,
  } = params;
  if (oldTotalBags <= 0) return null;

  const hamaliForOld = hamaliAlreadyZero ? 0 : Math.max(0, Number(hamaliRate ?? 0));
  const effSmall = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? oldTotalBags : oldSmallBags;
  const effBig = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? 0 : oldBigBags;
  const unbilledCap = hamaliForOld > 0 ? Math.max(0, calculateHamaliAmount(oldTotalBags, hamaliForOld) - Math.max(0, Number(alreadyBilledHamali ?? 0))) : 0;

  let completedNetRent = 0;
  let hamaliAmt = 0;
  if (effectiveRentType === 'Monthly') {
    const completedMonths = Math.max(0, calculateMonthlyElapsedCycles(inwardDate, movementDate) - 1);
    if (completedMonths === 0) {
      hamaliAmt = unbilledCap;
    } else {
      const fullHamali = hamaliForOld > 0 ? calculateHamaliAmount(oldTotalBags, hamaliForOld) : 0;
      const hamaliDone = hamaliAlreadyZero || (fullHamali > 0 && Math.max(0, Number(alreadyBilledHamali ?? 0)) >= fullHamali);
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
        hamaliAlreadySettled: hamaliDone,
      });
      if (hamaliDone) {
        hamaliAmt = 0;
        completedNetRent = completedInclusive;
      } else {
        const fullIncludedHamali = hamaliForOld > 0 ? Math.min(completedInclusive, fullHamali) : 0;
        hamaliAmt = Math.min(fullIncludedHamali, unbilledCap);
        completedNetRent = Number(Math.max(0, completedInclusive - fullIncludedHamali).toFixed(2));
      }
    }
  } else {
    const uncompletedKeys = resolveUncompletedPeriodKeys(inwardDate, movementDate);
    const originPeriodKey = resolveSeasonalElapsedPeriods(inwardDate, movementDate)[0]?.key ?? `SEASON_${seasonYearForInwardDate(inwardDate)}`;
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate, deliveryDate: movementDate, smallBags: effSmall, bigBags: effBig,
      seasonalRates, monthlyRates, excludePeriodKeys: Array.from(new Set([...excludePeriodKeys, ...uncompletedKeys])),
      hamaliRate: hamaliForOld, hamaliAlreadySettled: hamaliAlreadyZero,
    });
    completedNetRent = breakdown.netStorageRent ?? 0;
    if (breakdown.periods.some((p) => p.periodKey === originPeriodKey)) {
      hamaliAmt = Math.min(unbilledCap, Math.max(0, (breakdown.includedHamaliAmount ?? 0) + breakdown.hamaliAmount));
    } else if (!excludePeriodKeys.includes(originPeriodKey) && uncompletedKeys.includes(originPeriodKey)) {
      hamaliAmt = unbilledCap;
    } else {
      hamaliAmt = breakdown.periods.length > 0 ? Math.min(unbilledCap, breakdown.hamaliAmount) : 0;
    }
  }

  const priorBilled = Math.max(0, Number(alreadyBilledAmount ?? 0));
  const netPayableTotal = Number(Math.max(0, Number((completedNetRent + hamaliAmt).toFixed(2)) - priorBilled).toFixed(2));
  if (netPayableTotal <= 0) return null;

  const adjNetRent = priorBilled > 0
    ? Number(Math.max(0, netPayableTotal - Math.min(netPayableTotal, hamaliAmt)).toFixed(2))
    : Number(completedNetRent.toFixed(2));
  const adjHamali = Number(Math.max(0, netPayableTotal - adjNetRent).toFixed(2));

  return {
    amount: netPayableTotal, netRentAmount: adjNetRent, hamaliAmount: adjHamali,
    hamaliBags: adjHamali > 0 && hamaliForOld > 0 ? oldTotalBags : 0,
    hamaliRate: adjHamali > 0 ? hamaliForOld : 0, smallBags: oldSmallBags, bigBags: oldBigBags, bagType,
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
    hamaliGenerationMode = 'GENERATE',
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

  const deductPerBagForSeasonal = rentType !== 'Monthly' && hamaliGenerationMode === 'GENERATE' && typeof hamaliRate === 'number' && hamaliRate > 0;
  const deductOneTimeMonthly = rentType === 'Monthly' && hamaliGenerationMode === 'GENERATE' && typeof hamaliRate === 'number' && hamaliRate > 0;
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
