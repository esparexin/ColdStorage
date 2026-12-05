import type mongoose from 'mongoose';
import {
  calculateMultiRateMonthlyRent,
  resolveCommodityRateAtDate,
  resolveMonthlyCycleBoundaryDates,
  resolveSeasonalElapsedPeriods,
  resolveSeasonalRenewalPeriodRates,
  type BagType,
  type RateForBags,
  type RateVersionSnapshot,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { CommodityRateModel } from '../../../database/models/commodity-rate.model.js';
import { toEqId } from '../../../utils/query-sanitizer.js';

/**
 * Loads controller rate histories and commodity Hamali configuration to derive
 * boundary-effective `periodRatesByKey` for seasonal outward calculations.
 */
export async function resolveDeliverySeasonalPeriodRates(input: {
  commodityId: string;
  inwardDate: Date | string;
  deliveryDate: Date | string;
  fallbackMonthlyRates: RateForBags;
  isRatesInclusiveOfHamali?: boolean;
  session?: mongoose.ClientSession;
  preloadedSeasonalDoc?: RateVersionSnapshot | null;
  preloadedMonthlyDoc?: RateVersionSnapshot | null;
}): Promise<Record<string, RateForBags>> {
  const elapsedPeriods = resolveSeasonalElapsedPeriods(input.inwardDate, input.deliveryDate);
  const firstSeasonKey = elapsedPeriods.find((p) => p.period === 'SEASON')?.key;
  const needsBoundary = elapsedPeriods.some((p) => !(p.period === 'SEASON' && p.key === firstSeasonKey));
  if (!needsBoundary) return {};

  const sess = input.session ?? null;
  const [seasonalDoc, monthlyDoc, commodity] = await Promise.all([
    input.preloadedSeasonalDoc !== undefined
      ? Promise.resolve(input.preloadedSeasonalDoc)
      : CommodityRateModel.findOne({ commodityId: toEqId(input.commodityId), rentType: 'Seasonal', isActive: true }).session(sess),
    input.preloadedMonthlyDoc !== undefined
      ? Promise.resolve(input.preloadedMonthlyDoc)
      : CommodityRateModel.findOne({ commodityId: toEqId(input.commodityId), rentType: 'Monthly', isActive: true }).session(sess),
    CommodityModel.findOne({ id: toEqId(input.commodityId) }).session(sess),
  ]);

  return resolveSeasonalRenewalPeriodRates({
    elapsedPeriods,
    firstSeasonKey,
    seasonalRateDoc: seasonalDoc,
    monthlyRateDoc: monthlyDoc,
    fallbackMonthlyRates: input.fallbackMonthlyRates,
    commodityHamaliRate: commodity?.hamaliRate ?? 0,
    isHamaliApplicable: Boolean(commodity?.isHamaliApplicable),
    isRatesInclusiveOfHamali: input.isRatesInclusiveOfHamali,
  });
}

/**
 * Computes Monthly outward rent where cycle 0 uses the GRN agreed rates and each
 * subsequent monthly boundary cycle (c >= 1) resolves the controller Monthly rate
 * effective on that cycle's start date, falling back to `cycle0Rates` if unconfigured.
 */
export async function computeBoundaryMonthlyOutwardRent(input: {
  commodityId: string;
  inwardDate: Date | string;
  deliveryDate: Date | string;
  bagType?: BagType;
  bagCategory?: string | null;
  smallBags: number;
  bigBags: number;
  totalBags: number;
  cycle0Rates: { small: number; big: number; single?: number | null };
  startCycleIndex?: number;
  session?: mongoose.ClientSession;
  preloadedMonthlyDoc?: RateVersionSnapshot | null;
}): Promise<number> {
  const startIdx = input.startCycleIndex ?? 0;
  const allBoundaries = resolveMonthlyCycleBoundaryDates(input.inwardDate, input.deliveryDate);
  const targetBoundaries = allBoundaries.slice(startIdx);
  if (targetBoundaries.length === 0) return 0;

  const needsLookup = targetBoundaries.some((_, i) => startIdx + i > 0);
  const monthlyDoc = !needsLookup
    ? null
    : input.preloadedMonthlyDoc !== undefined
    ? input.preloadedMonthlyDoc
    : await CommodityRateModel.findOne({ commodityId: toEqId(input.commodityId), rentType: 'Monthly', isActive: true }).session(input.session ?? null);

  const isSplit = input.bagType === 'S+B' || input.bagType === 'S/B';
  const cycleRates = targetBoundaries.map((boundaryDate, idx) => {
    const absIdx = startIdx + idx;
    const resolved = absIdx > 0 ? resolveCommodityRateAtDate(monthlyDoc, boundaryDate) : null;
    if (resolved) {
      const s = resolved.smallRate;
      const b = resolved.bigRate ?? resolved.smallRate;
      return isSplit ? { smallRate: s, bigRate: b } : { bagPrice: input.bagType === 'B' ? b : s };
    }
    if (isSplit) {
      return { smallRate: input.cycle0Rates.small, bigRate: input.cycle0Rates.big };
    }
    const singlePrice = input.cycle0Rates.single ?? (input.bagType === 'B' ? input.cycle0Rates.big : input.cycle0Rates.small);
    return { bagPrice: singlePrice };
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
