import {
  calculateMultiRateMonthlyRent,
  calculateRentAmount,
  resolveCommodityRateAtDate,
  resolveMonthlyCycleBoundaryDates,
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
}): Record<string, RateForBags> | undefined {
  if (!input.seasonalRateDoc && !input.monthlyRateDoc) return undefined;
  const elapsedPeriods = resolveSeasonalElapsedPeriods(input.inwardDate, input.deliveryDate);
  const firstSeasonKey = elapsedPeriods.find((p) => p.period === 'SEASON')?.key;
  return resolveSeasonalRenewalPeriodRates({
    elapsedPeriods,
    firstSeasonKey,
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
}): number {
  if (!input.inwardDate || !input.deliveryDate || !input.monthlyRateDoc) {
    return calculateRentAmount({
      rentType: 'Monthly',
      bags: input.totalBags,
      bagType: input.bagType,
      bagCategory: input.bagCategory,
      smallBags: input.smallBags,
      bigBags: input.bigBags,
      smallBagPrice: input.bagType ? input.cycle0Small : undefined,
      bigBagPrice: input.bagType ? input.cycle0Big : undefined,
      bagPrice: input.bagType ? undefined : (input.cycle0Single ?? input.cycle0Small),
      rentMonths: input.rentMonths,
    });
  }

  const startIdx = input.startCycleIndex ?? 0;
  const targetBoundaries = resolveMonthlyCycleBoundaryDates(input.inwardDate, input.deliveryDate).slice(startIdx);
  if (targetBoundaries.length === 0) return 0;

  const isSplit = input.bagType === 'S+B' || input.bagType === 'S/B';
  const cycleRates = targetBoundaries.map((boundaryDate, idx) => {
    const absIdx = startIdx + idx;
    const resolved = absIdx > 0 ? resolveCommodityRateAtDate(input.monthlyRateDoc, boundaryDate) : null;
    if (resolved) {
      return isSplit
        ? { smallRate: resolved.smallRate, bigRate: resolved.bigRate }
        : { bagPrice: input.bagType === 'B' ? resolved.bigRate : resolved.smallRate };
    }
    if (isSplit) return { smallRate: input.cycle0Small, bigRate: input.cycle0Big };
    return { bagPrice: input.cycle0Single ?? (input.bagType === 'B' ? input.cycle0Big : input.cycle0Small) };
  });

  return calculateMultiRateMonthlyRent({
    bagType: input.bagType,
    bagCategory: input.bagCategory,
    smallBags: input.smallBags,
    bigBags: input.bigBags,
    totalBags: input.totalBags,
    cycleRates,
  });
}
