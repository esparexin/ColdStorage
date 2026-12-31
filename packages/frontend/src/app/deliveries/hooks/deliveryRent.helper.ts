import {
  calculate3MAdditionalMonths,
  calculateMonthlyElapsedCycles,
  calculateOutwardSeasonalBreakdown,
  calculateRentAmount,
  deriveNetStorageRate,
  isHybridBagCategory,
  resolveHybridPeriodRatesByKey,
  resolveHybridYearlyMonthlyRatesMap,
  resolveOutwardRates,
  shouldEvaluateSeasonalBreakdown,
  type BagType,
  type OutwardBagCategory,
  type RateVersionSnapshot,
  type RentType,
  type YearlyHybridRates,
} from '@cold-storage/contracts';
import { computeFrontendBoundaryMonthlyRent, resolveFrontendSeasonalPeriodRates } from './deliveryRenewalRates.helper';

export interface ComputeOutwardRentParams {
  rentType: RentType;
  bagType?: BagType;
  bagCategory?: OutwardBagCategory;
  smallBags?: number;
  bigBags?: number;
  quantity?: number;
  manualBagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  yearlyHybridRates?: YearlyHybridRates;
  completedRentThrough?: Date | string | null;
  lockedPeriodKeys?: string[];
  rentMonths?: number | null;
  inwardDate?: Date | string | null;
  deliveryDate?: Date | string | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  bagPrice?: number | null;
  monthlySmallBagPrice?: number | null;
  monthlyBigBagPrice?: number | null;
  periodRatesByKey?: Record<string, { small: number; big: number }>;
  excludePeriodKeys?: string[];
  hamaliRate?: number | null;
  commodityHamaliRate?: number | null;
  isHamaliApplicable?: boolean;
  seasonalRateDoc?: RateVersionSnapshot | null;
  monthlyRateDoc?: RateVersionSnapshot | null;
  hasSeasonalRates?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  hamaliAlreadySettled?: boolean;
  monthlyStartCycleIndex?: number;
}

export function resolveOutwardBillableMonths(params: {
  rentType: RentType;
  inwardDate?: Date | string | null;
  deliveryDate?: Date | string | null;
  rentMonths?: number | null;
}): number {
  if (params.rentType === 'Monthly' && params.inwardDate && params.deliveryDate) {
    return calculateMonthlyElapsedCycles(params.inwardDate, params.deliveryDate);
  }
  return params.rentMonths ?? 1;
}

export function getOutwardEffectiveRates(
  rentType: RentType,
  overrides?: { smallBagPrice?: number | null; bigBagPrice?: number | null; bagPrice?: number | null } | null,
): { small: number; big: number } {
  return resolveOutwardRates(rentType, overrides);
}

export function computeOutwardRentCharge(params: ComputeOutwardRentParams): number {
  const { rentType, bagType, bagCategory, smallBags = 0, bigBags = 0 } = params;
  const isSeasonalEval = shouldEvaluateSeasonalBreakdown({
    rentType,
    inwardDate: params.inwardDate,
    deliveryDate: params.deliveryDate,
    hasSeasonalRates: typeof params.smallBagPrice === 'number' || typeof params.seasonalBagPrice === 'number',
  });

  const isHybrid = bagType === 'Hybrid' || isHybridBagCategory(bagCategory);

  const hRate = typeof params.hamaliRate === 'number' && params.hamaliRate > 0 ? params.hamaliRate : 0;
  const isInclusive = params.isRatesInclusiveOfHamali ?? hRate > 0;
  const hamaliSettled = Boolean(params.hamaliAlreadySettled);

  if (isHybrid) {
    const qty = params.quantity ?? (smallBags + bigBags);
    const sRate = params.seasonalBagPrice ?? params.manualBagPrice ?? params.bagPrice ?? 0;
    const mRate = params.monthlyBagPrice ?? params.manualBagPrice ?? params.bagPrice ?? 0;
    if (qty <= 0) return 0;
    const yrInput = params.yearlyHybridRates && params.inwardDate && params.deliveryDate ? {
      rentType, inwardDate: params.inwardDate, operationalDate: params.deliveryDate,
      completedRentThrough: params.completedRentThrough, excludePeriodKeys: params.excludePeriodKeys,
      baseSeasonalRate: sRate, baseMonthlyRate: mRate, yearlyHybridRates: params.yearlyHybridRates,
      lockedPeriodKeys: params.lockedPeriodKeys,
    } : null;
    const yearlyMonthlyRatesByYear = yrInput ? resolveHybridYearlyMonthlyRatesMap(yrInput) : undefined;

    if (rentType === 'Seasonal_3M' && params.inwardDate && params.deliveryDate) {
      const extraMonths = calculate3MAdditionalMonths(params.inwardDate, params.deliveryDate);
      const baseRate = hamaliSettled && isInclusive && hRate > 0 ? deriveNetStorageRate(sRate, hRate) : sRate;
      const baseRent = (params.monthlyStartCycleIndex ?? 0) >= 3 ? 0 : calculateRentAmount({ rentType: 'Seasonal_3M', bags: qty, bagType: 'Hybrid', bagCategory: bagCategory ?? 'Hybrid', bagPrice: baseRate, rentMonths: 1 });
      const extraRent = extraMonths > 0
        ? computeFrontendBoundaryMonthlyRent({
            inwardDate: params.inwardDate, deliveryDate: params.deliveryDate, rentMonths: extraMonths,
            bagType: 'Hybrid', bagCategory: bagCategory ?? 'Hybrid', smallBags: 0, bigBags: 0, totalBags: qty,
            cycle0Small: mRate, cycle0Big: mRate, cycle0Single: mRate, yearlyMonthlyRatesByYear,
            monthlyRateDoc: undefined, startCycleIndex: Math.max(3, params.monthlyStartCycleIndex ?? 0), firstEligibleCycleIndex: hamaliSettled ? 0 : params.monthlyStartCycleIndex, hamaliRate: hRate, isHamaliApplicable: hRate > 0, isRatesInclusiveOfHamali: isInclusive, hamaliAlreadySettled: hamaliSettled,
          })
        : 0;
      return Number((baseRent + extraRent).toFixed(2));
    }

    if (isSeasonalEval && params.inwardDate && params.deliveryDate) {
      const periodRatesByKey = params.periodRatesByKey ?? (yrInput ? resolveHybridPeriodRatesByKey({
        ...yrInput, hamaliRate: hRate, isRatesInclusiveOfHamali: isInclusive, hamaliAlreadySettled: hamaliSettled,
      }) : undefined);
      const breakdown = calculateOutwardSeasonalBreakdown({
        inwardDate: params.inwardDate, deliveryDate: params.deliveryDate,
        smallBags: qty, bigBags: 0, seasonalRates: { small: sRate, big: sRate }, monthlyRates: { small: mRate, big: mRate },
        periodRatesByKey, excludePeriodKeys: params.excludePeriodKeys, hamaliRate: hRate,
        isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, hamaliAlreadySettled: hamaliSettled,
      });
      return breakdown.totalRent;
    }

    const months = resolveOutwardBillableMonths({ rentType, inwardDate: params.inwardDate, deliveryDate: params.deliveryDate, rentMonths: params.rentMonths });
    if (rentType === 'Monthly') {
      const mStart = params.monthlyStartCycleIndex ?? 0;
      return computeFrontendBoundaryMonthlyRent({
        inwardDate: params.inwardDate, deliveryDate: params.deliveryDate, rentMonths: months,
        bagType: 'Hybrid', bagCategory: bagCategory ?? 'Hybrid', smallBags: 0, bigBags: 0, totalBags: qty,
        cycle0Small: mRate, cycle0Big: mRate, cycle0Single: mRate, monthlyRateDoc: undefined,
        startCycleIndex: mStart, firstEligibleCycleIndex: mStart, yearlyMonthlyRatesByYear,
        hamaliRate: hRate, isHamaliApplicable: hRate > 0, isRatesInclusiveOfHamali: isInclusive, hamaliAlreadySettled: hamaliSettled,
      });
    }
    const flatRate = hamaliSettled && isInclusive && hRate > 0 ? deriveNetStorageRate(sRate, hRate) : sRate;
    return calculateRentAmount({ rentType, bags: qty, bagType: 'Hybrid', bagCategory: bagCategory ?? 'Hybrid', bagPrice: flatRate, rentMonths: months });
  }

  const { small: smallRate, big: bigRate } = resolveOutwardRates(rentType, {
    smallBagPrice: params.smallBagPrice,
    bigBagPrice: params.bigBagPrice,
    bagPrice: params.bagPrice,
  });

  const hasSpecificCounts = (smallBags || 0) > 0 || (bigBags || 0) > 0;
  const effectiveSmall = hasSpecificCounts ? (smallBags || 0) : bagCategory === 'Big' ? 0 : smallBags;
  const effectiveBig = hasSpecificCounts ? (bigBags || 0) : bagCategory === 'Small' ? 0 : bigBags;
  const totalBags = effectiveSmall + effectiveBig;

  if (totalBags <= 0) return 0;

  if (rentType === 'Seasonal_3M' && params.inwardDate && params.deliveryDate) {
    const monthlySmall = params.monthlySmallBagPrice ?? smallRate;
    const monthlyBig = params.monthlyBigBagPrice ?? bigRate;
    const extraMonths = calculate3MAdditionalMonths(params.inwardDate, params.deliveryDate);
    const baseSmall = hamaliSettled && isInclusive && hRate > 0 ? deriveNetStorageRate(smallRate, hRate) : smallRate;
    const baseBig = hamaliSettled && isInclusive && hRate > 0 ? deriveNetStorageRate(bigRate, hRate) : bigRate;
    const baseRent = (params.monthlyStartCycleIndex ?? 0) >= 3 ? 0 : calculateRentAmount({
      rentType: 'Seasonal_3M', bags: totalBags, bagType: 'S+B', smallBags: effectiveSmall, bigBags: effectiveBig,
      smallBagPrice: baseSmall, bigBagPrice: baseBig, rentMonths: 1,
    });
    const extraRent = extraMonths > 0
      ? computeFrontendBoundaryMonthlyRent({
          inwardDate: params.inwardDate, deliveryDate: params.deliveryDate, rentMonths: extraMonths,
          bagType: 'S+B', smallBags: effectiveSmall, bigBags: effectiveBig, totalBags,
          cycle0Small: monthlySmall, cycle0Big: monthlyBig, monthlyRateDoc: params.monthlyRateDoc, startCycleIndex: Math.max(3, params.monthlyStartCycleIndex ?? 0), firstEligibleCycleIndex: hamaliSettled ? 0 : params.monthlyStartCycleIndex,
          hamaliRate: hRate, isHamaliApplicable: hRate > 0, isRatesInclusiveOfHamali: isInclusive,
        })
      : 0;
    return Number((baseRent + extraRent).toFixed(2));
  }

  if (isSeasonalEval && params.inwardDate && params.deliveryDate) {
    const seasonalSmall = (rentType === 'Monthly' ? params.smallBagPrice : smallRate) ?? smallRate;
    const seasonalBig = (rentType === 'Monthly' ? params.bigBagPrice : bigRate) ?? bigRate;
    const monthlySmall = params.monthlySmallBagPrice ?? seasonalSmall;
    const monthlyBig = params.monthlyBigBagPrice ?? seasonalBig;
    const periodRatesByKey = params.periodRatesByKey ?? resolveFrontendSeasonalPeriodRates({
      inwardDate: params.inwardDate, deliveryDate: params.deliveryDate,
      seasonalRateDoc: params.seasonalRateDoc, monthlyRateDoc: params.monthlyRateDoc,
      fallbackMonthlyRates: { small: monthlySmall, big: monthlyBig },
      commodityHamaliRate: hRate === 0 ? 0 : (params.commodityHamaliRate ?? hRate),
      isHamaliApplicable: hRate > 0 && (params.isHamaliApplicable ?? true),
      isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
      hamaliAlreadySettled: hamaliSettled,
    });
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: params.inwardDate, deliveryDate: params.deliveryDate, smallBags: effectiveSmall, bigBags: effectiveBig,
      seasonalRates: { small: seasonalSmall, big: seasonalBig }, monthlyRates: { small: monthlySmall, big: monthlyBig },
      excludePeriodKeys: params.excludePeriodKeys, hamaliRate: hRate,
      isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, hamaliAlreadySettled: hamaliSettled, periodRatesByKey,
    });
    return breakdown.totalRent;
  }

  const billableMonths = resolveOutwardBillableMonths({ rentType, inwardDate: params.inwardDate, deliveryDate: params.deliveryDate, rentMonths: params.rentMonths });
  if (rentType === 'Monthly') {
    const mStart = params.monthlyStartCycleIndex ?? 0;
    return computeFrontendBoundaryMonthlyRent({
      inwardDate: params.inwardDate, deliveryDate: params.deliveryDate, rentMonths: billableMonths,
      bagType: 'S+B', smallBags: effectiveSmall, bigBags: effectiveBig, totalBags,
      cycle0Small: smallRate, cycle0Big: bigRate, monthlyRateDoc: params.monthlyRateDoc,
      startCycleIndex: mStart, firstEligibleCycleIndex: mStart,
      hamaliRate: hRate, isHamaliApplicable: hRate > 0, isRatesInclusiveOfHamali: isInclusive, hamaliAlreadySettled: hamaliSettled,
    });
  }
  return calculateRentAmount({ rentType, bags: totalBags, bagType: 'S+B', smallBags: effectiveSmall, bigBags: effectiveBig, smallBagPrice: smallRate, bigBagPrice: bigRate, rentMonths: billableMonths });
}

export function formatOutwardRentFormula(
  rentType: RentType,
  category: OutwardBagCategory | BagType,
  smallQty: number,
  bigQty: number,
  smallRate: number,
  bigRate: number,
  months?: number | null,
): string {
  const term = rentType === 'Seasonal'
    ? 'season total'
    : rentType === 'Seasonal_3M'
      ? '3-mo season total'
      : `${months ?? 1} mo`;
  if (category === 'Hybrid' || isHybridBagCategory(category)) {
    const totalQty = smallQty + bigQty;
    return `${totalQty} Hybrid bags × ₹${smallRate}/bag × ${term}`;
  }
  if (category === 'Small' || category === 'S') {
    return `${smallQty} bags × ₹${smallRate}/bag × ${term}`;
  }
  if (category === 'Big' || category === 'B') {
    return `${bigQty} bags × ₹${bigRate}/bag × ${term}`;
  }
  return `(${smallQty} Small × ₹${smallRate} + ${bigQty} Big × ₹${bigRate}) × ${term}`;
}
