import {
  calculateBoundaryMonthlySubscription,
  resolveSeasonalElapsedPeriods,
  resolveSeasonalRenewalPeriodRates,
  type BagType,
  type RateForBags,
  type RateVersionSnapshot,
} from '@cold-storage/contracts';

export function resolveFrontendSeasonalPeriodRates(input: {
  inwardDate: Date | string;
  deliveryDate: Date | string;
  seasonalRateDoc?: RateVersionSnapshot | null;
  monthlyRateDoc?: RateVersionSnapshot | null;
  fallbackMonthlyRates: RateForBags;
  commodityHamaliRate?: number | null;
  isHamaliApplicable?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  hamaliAlreadySettled?: boolean;
}): Record<string, RateForBags> | undefined {
  if (!input.seasonalRateDoc && !input.monthlyRateDoc && !input.hamaliAlreadySettled) return undefined;
  const elapsedPeriods = resolveSeasonalElapsedPeriods(input.inwardDate, input.deliveryDate);
  const firstEligibleKey = elapsedPeriods[0]?.key;
  return resolveSeasonalRenewalPeriodRates({
    elapsedPeriods,
    firstEligibleKey,
    hamaliAlreadySettled: input.hamaliAlreadySettled,
    seasonalRateDoc: input.seasonalRateDoc,
    monthlyRateDoc: input.monthlyRateDoc,
    fallbackMonthlyRates: input.fallbackMonthlyRates,
    commodityHamaliRate: input.commodityHamaliRate ?? 0,
    isHamaliApplicable: input.isHamaliApplicable ?? ((input.commodityHamaliRate ?? 0) > 0),
    isRatesInclusiveOfHamali: input.isRatesInclusiveOfHamali,
  });
}

export function computeFrontendBoundaryMonthlyRent(input: {
  inwardDate?: Date | string | null;
  deliveryDate?: Date | string | null;
  rentMonths: number;
  bagType?: BagType;
  bagCategory?: string | null;
  smallBags: number;
  bigBags: number;
  totalBags: number;
  cycle0Small: number;
  cycle0Big: number;
  cycle0Single?: number | null;
  monthlyRateDoc?: RateVersionSnapshot | null;
  startCycleIndex?: number;
  firstEligibleCycleIndex?: number;
  hamaliRate?: number | null;
  isHamaliApplicable?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  hamaliAlreadySettled?: boolean;
  yearlyMonthlyRatesByYear?: Record<string, number>;
}): number {
  return calculateBoundaryMonthlySubscription({
    inwardDate: input.inwardDate,
    deliveryDate: input.deliveryDate,
    rentMonths: input.rentMonths,
    bagType: input.bagType,
    bagCategory: input.bagCategory,
    smallBags: input.smallBags,
    bigBags: input.bigBags,
    totalBags: input.totalBags,
    cycle0Rates: { small: input.cycle0Small, big: input.cycle0Big, single: input.cycle0Single },
    monthlyRateDoc: input.monthlyRateDoc,
    startCycleIndex: input.startCycleIndex,
    firstEligibleCycleIndex: input.firstEligibleCycleIndex,
    hamaliRate: input.hamaliRate,
    isHamaliApplicable: input.isHamaliApplicable,
    isRatesInclusiveOfHamali: input.isRatesInclusiveOfHamali,
    hamaliAlreadySettled: input.hamaliAlreadySettled,
    ...(input.yearlyMonthlyRatesByYear ? { yearlyMonthlyRatesByYear: input.yearlyMonthlyRatesByYear } : {}),
  }).totalRent;
}
