import { isHybridBagCategory, type BagType } from './bags.js';
import { hasCompletedStorage, resolveCalendarPeriodRates } from './calendar-rates.js';
import type { RateVersionSnapshot } from './commodity-rate.js';
import type { RentType } from './grn-rent.js';
import { calculateHamaliAmount, deriveNetStorageRate } from './hamali.js';
import type { HybridRenewal } from './hybrid-subscription.js';
import {
  resolveHybridPriorStockPricing,
  type PeriodRatesByKey,
  type YearlyHybridRates,
} from './hybrid-year-rates.js';
import { resolveCompletedMergePeriods, resolveUncompletedPeriodKeys } from './merge-periods.js';
import { resolveInitialSubscriptionRates, completedThreeMonthStorage, calculateBoundaryMonthlySubscription, resolveCompletedMonthlyPreRepackCycles } from './monthly-boundary-pricing.js';
import { calculateMonthlyElapsedCycles, calculateRentAmount, deriveBagPrice } from './pricing.js';
import { seasonYearForInwardDate } from './rent-extension.js';
import { calculateOutwardSeasonalBreakdown, resolveSeasonalElapsedPeriods } from './seasonal-periods.js';
// Keep the original monthly anniversary. Seasonal periods use calendar boundaries.
export function activeStorageStart<T extends Date | string>(
  grn: { date: T; completedRentThrough?: T | null; rentType?: RentType | null },
): T {
  return grn.rentType !== 'Seasonal_3M' && grn.completedRentThrough &&
    settledStoragePeriods(grn.date, grn.completedRentThrough).length > 0
    ? grn.completedRentThrough : grn.date;
}
export function settledStoragePeriods(inwardDate: Date | string, through?: Date | string | null): string[] {
  return through ? resolveCompletedMergePeriods({
    inwardDate, movementDate: through, billedExtensionKeys: [],
  }).completedPeriods.map(p => p.key) : [];
}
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
  hamaliRate: number; intakeHamaliRate?: number | null; hamaliAlreadyZero?: boolean; excludePeriodKeys?: string[];
  completedRentThrough?: Date | string | null;
  seasonalRateDoc?: RateVersionSnapshot | null;
  monthlyRateDoc?: RateVersionSnapshot | null;
  storageOnly?: boolean; hybridRenewals?: HybridRenewal[]; lockedPeriodKeys?: string[];
  hybridMovement?: 'continuing' | 'mergeSource';
  yearlyHybridRates?: YearlyHybridRates;
  periodRatesByKey?: PeriodRatesByKey;
  storedRentAmount?: number | null;
  alreadyBilledAmount?: number | null; alreadyBilledHamali?: number | null;
}
/** Settles ONLY completed subscription periods (₹0 when none completed) plus unbilled historical Hamali. */
export function computeRepackPriorStockBill(params: ComputeRepackPriorStockBillInput): RepackPriorStockBillSummary | null {
  const {
    inwardDate, movementDate, effectiveRentType, bagType, oldTotalBags, oldSmallBags, oldBigBags,
    isHybrid = false, seasonalRates, monthlyRates, bagPrice, smallBagPrice, bigBagPrice,
    hamaliRate, hamaliAlreadyZero = false, excludePeriodKeys = [], alreadyBilledAmount = 0, alreadyBilledHamali = 0,
  } = params;
  if (oldTotalBags <= 0 || (params.storageOnly && !hasCompletedStorage(params))) return null;
  const hamaliForOld = hamaliAlreadyZero && !params.storageOnly ? 0 : Math.max(0, Number(hamaliRate ?? 0));
  const hybridHamali = params.intakeHamaliRate ?? hamaliForOld;
  const effSmall = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? oldTotalBags : oldSmallBags;
  const effBig = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? 0 : oldBigBags;
  const effBagType: BagType = isHybrid ? 'Hybrid' : bagType;
  const hyb = isHybrid && params.storageOnly ? resolveHybridPriorStockPricing({
    effectiveRentType, inwardDate, movementDate, completedRentThrough: params.completedRentThrough, excludePeriodKeys, lockedPeriodKeys: params.lockedPeriodKeys,
    seasonalSmall: seasonalRates.small, monthlySmall: monthlyRates.small, bagPrice, hamaliRate: hybridHamali,
    yearlyHybridRates: params.yearlyHybridRates, periodRatesByKey: params.periodRatesByKey, hybridMovement: params.hybridMovement,
  }) : null;
  if (hyb?.skip) return null;
  const effSeasonalRates = hyb ? { small: hyb.s, big: hyb.s } : seasonalRates;
  const effMonthlyRates = hyb ? { small: hyb.m, big: hyb.m } : monthlyRates;
  const effHamali = hyb ? hybridHamali : hamaliForOld;
  const unbilledCap = !params.storageOnly && hamaliForOld > 0 ? Math.max(0, calculateHamaliAmount(oldTotalBags, hamaliForOld) - Math.max(0, Number(alreadyBilledHamali ?? 0))) : 0;
  const initial = params.storageOnly && !isHybrid && effectiveRentType !== 'Seasonal' ? resolveInitialSubscriptionRates(
    { date: inwardDate, smallBagPrice, bigBagPrice, bagPrice, hamaliRate: params.intakeHamaliRate },
    effectiveRentType === 'Monthly' ? params.monthlyRateDoc : params.seasonalRateDoc, hamaliForOld,
  ) : undefined;
  let completedNetRent = 0, hamaliAmt = 0;
  if (effectiveRentType === 'Seasonal_3M' && params.storageOnly) {
    completedNetRent = completedThreeMonthStorage({
      inwardDate, deliveryDate: movementDate, completedRentThrough: params.completedRentThrough, seasonalRates: initial ?? effSeasonalRates,
      smallBags: effSmall, bigBags: effBig, totalBags: oldTotalBags, bagType: effBagType, bagCategory: isHybrid ? 'Hybrid' : undefined,
      cycle0Rates: { ...effMonthlyRates, single: effMonthlyRates.small }, monthlyRateDoc: params.monthlyRateDoc,
      hamaliRate: effHamali, yearlyMonthlyRatesByYear: hyb?.yearlyMonthlyMap,
    });
  } else if (effectiveRentType === 'Monthly') {
    const startCycleIndex = resolveCompletedMonthlyPreRepackCycles(inwardDate, params.completedRentThrough, movementDate);
    const completedMonths = Math.max(0, calculateMonthlyElapsedCycles(inwardDate, movementDate) - 1 - startCycleIndex);
    if (completedMonths === 0) hamaliAmt = unbilledCap;
    else {
      const fullHamali = !params.storageOnly && hamaliForOld > 0 ? calculateHamaliAmount(oldTotalBags, hamaliForOld) : 0;
      const hamaliDone = params.storageOnly || hamaliAlreadyZero || (fullHamali > 0 && Math.max(0, Number(alreadyBilledHamali ?? 0)) >= fullHamali);
      const { totalRent: completedInclusive } = calculateBoundaryMonthlySubscription({
        inwardDate, deliveryDate: movementDate, cycleCountOverride: completedMonths, startCycleIndex,
        bagType: effBagType, bagCategory: isHybrid ? 'Hybrid' : undefined, smallBags: effSmall, bigBags: effBig, totalBags: oldTotalBags,
        monthlyRateDoc: params.monthlyRateDoc, yearlyMonthlyRatesByYear: hyb?.yearlyMonthlyMap, hamaliRate: effHamali, hamaliAlreadySettled: hamaliDone,
        cycle0Rates: initial ?? { small: isHybrid ? effMonthlyRates.small : smallBagPrice ?? effMonthlyRates.small,
          big: isHybrid ? effMonthlyRates.big : bigBagPrice ?? effMonthlyRates.big, single: isHybrid ? effMonthlyRates.small : (bagPrice ?? undefined) },
      });
      if (hamaliDone) { hamaliAmt = 0; completedNetRent = completedInclusive; }
      else {
        const incH = effHamali > 0 ? Math.min(completedInclusive, fullHamali) : 0;
        hamaliAmt = Math.min(incH, unbilledCap);
        completedNetRent = Number(Math.max(0, completedInclusive - incH).toFixed(2));
      }
    }
  } else {
    const uncompletedKeys = resolveUncompletedPeriodKeys(inwardDate, movementDate);
    const originPeriodKey = resolveSeasonalElapsedPeriods(inwardDate, movementDate)[0]?.key ?? `SEASON_${seasonYearForInwardDate(inwardDate)}`;
    const excl = Array.from(new Set([...excludePeriodKeys, ...uncompletedKeys, ...settledStoragePeriods(inwardDate, params.completedRentThrough)]));
    const periodRatesByKey = params.periodRatesByKey ?? (hyb ? hyb.periodRatesByKey : params.storageOnly ? resolveCalendarPeriodRates({
      grn: { date: inwardDate, smallBagPrice, bigBagPrice, bagPrice: params.seasonalRateDoc ? null : bagPrice, hamaliRate: params.intakeHamaliRate ?? hamaliForOld },
      inwardDate, deliveryDate: movementDate, hamaliAlreadySettled: hamaliAlreadyZero, seasonalRateDoc: params.seasonalRateDoc,
      monthlyRateDoc: params.monthlyRateDoc, dispatchHamali: hamaliForOld, isHamaliApplicable: hamaliForOld > 0, fallbackMonthlyRates: effMonthlyRates,
    }) : undefined);
    const breakdown = calculateOutwardSeasonalBreakdown({
      periodRatesByKey, inwardDate, deliveryDate: movementDate, smallBags: effSmall, bigBags: effBig,
      seasonalRates: effSeasonalRates, monthlyRates: effMonthlyRates, excludePeriodKeys: excl,
      hamaliRate: effHamali, hamaliAlreadySettled: hyb ? true : hamaliAlreadyZero,
    });
    completedNetRent = breakdown.netStorageRent ?? 0;
    if (breakdown.periods.some((p) => p.periodKey === originPeriodKey)) hamaliAmt = Math.min(unbilledCap, Math.max(0, (breakdown.includedHamaliAmount ?? 0) + breakdown.hamaliAmount));
    else if (!excludePeriodKeys.includes(originPeriodKey) && uncompletedKeys.includes(originPeriodKey)) hamaliAmt = unbilledCap;
    else hamaliAmt = breakdown.periods.length > 0 ? Math.min(unbilledCap, breakdown.hamaliAmount) : 0;
  }
  if (params.storageOnly) hamaliAmt = 0;
  const priorBilled = Math.max(0, Number(alreadyBilledAmount ||
    (params.storageOnly && !params.completedRentThrough ? params.storedRentAmount : 0) || 0));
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
  rentType: RentType; resultingBagType: BagType;
  newTotalBags: number; newSmallBags: number; newBigBags: number;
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
  storageOnly?: boolean;
  priorActiveDeliveredRent?: number | null;
}

/** New active storage is informational until outward or the next completed subscription. */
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

  const deductPerBagForSeasonal = rentType !== 'Monthly' && (params.storageOnly || hamaliGenerationMode === 'GENERATE') && typeof hamaliRate === 'number' && hamaliRate > 0;
  const deductOneTimeMonthly = rentType === 'Monthly' && (params.storageOnly || hamaliGenerationMode === 'GENERATE') && typeof hamaliRate === 'number' && hamaliRate > 0;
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
