import { isHybridBagCategory, type BagType } from './bags.js';
import type { RentType } from './grn-rent.js';
import { calculateHamaliAmount, deriveNetStorageRate } from './hamali.js';
import { calculateRentAmount, deriveBagPrice } from './pricing.js';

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
