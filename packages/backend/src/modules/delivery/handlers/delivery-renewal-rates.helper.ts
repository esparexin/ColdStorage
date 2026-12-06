import type mongoose from 'mongoose';
import {
  calculateBoundaryMonthlySubscription,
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
  hamaliAlreadySettled?: boolean;
  effectiveHamaliRate?: number | null;
  session?: mongoose.ClientSession;
  preloadedSeasonalDoc?: RateVersionSnapshot | null;
  preloadedMonthlyDoc?: RateVersionSnapshot | null;
}): Promise<Record<string, RateForBags>> {
  const elapsedPeriods = resolveSeasonalElapsedPeriods(input.inwardDate, input.deliveryDate);
  const firstEligibleKey = elapsedPeriods[0]?.key;
  const needsBoundary = input.hamaliAlreadySettled || elapsedPeriods.some((p) => p.key !== firstEligibleKey);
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

  const isZeroExempt = input.effectiveHamaliRate === 0;
  const hamaliVal = isZeroExempt ? 0 : (commodity?.hamaliRate ?? input.effectiveHamaliRate ?? 0);
  const isHamaliApp = !isZeroExempt && (Boolean(commodity?.isHamaliApplicable) || (input.effectiveHamaliRate ?? 0) > 0);
  return resolveSeasonalRenewalPeriodRates({
    elapsedPeriods,
    firstEligibleKey,
    hamaliAlreadySettled: input.hamaliAlreadySettled,
    seasonalRateDoc: seasonalDoc,
    monthlyRateDoc: monthlyDoc,
    fallbackMonthlyRates: input.fallbackMonthlyRates,
    commodityHamaliRate: hamaliVal,
    isHamaliApplicable: isHamaliApp,
    isRatesInclusiveOfHamali: isZeroExempt ? false : input.isRatesInclusiveOfHamali,
  });
}

/**
 * Computes Monthly outward rent where cycle 0 uses the GRN agreed rates and each
 * subsequent monthly boundary cycle (c >= 1) resolves the controller Monthly rate
 * effective on that cycle's start date, deducting applicable boundary Hamali.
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
  firstEligibleCycleIndex?: number;
  hamaliRate?: number | null;
  isHamaliApplicable?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  hamaliAlreadySettled?: boolean;
  session?: mongoose.ClientSession;
  preloadedMonthlyDoc?: RateVersionSnapshot | null;
}): Promise<number> {
  const startIdx = input.startCycleIndex ?? 0;
  const sess = input.session ?? null;
  const [monthlyDoc, commodity] = await Promise.all([
    input.preloadedMonthlyDoc !== undefined
      ? Promise.resolve(input.preloadedMonthlyDoc)
      : CommodityRateModel.findOne({ commodityId: toEqId(input.commodityId), rentType: 'Monthly', isActive: true }).session(sess),
    input.hamaliRate !== undefined || input.isHamaliApplicable !== undefined
      ? Promise.resolve(null)
      : CommodityModel.findOne({ id: toEqId(input.commodityId) }).session(sess),
  ]);

  const effHamali = input.hamaliRate !== undefined ? input.hamaliRate : (commodity?.isHamaliApplicable ? (commodity.hamaliRate ?? 0) : 0);
  const isHamaliApp = input.isHamaliApplicable !== undefined ? input.isHamaliApplicable : Boolean((effHamali ?? 0) > 0);
  return calculateBoundaryMonthlySubscription({
    inwardDate: input.inwardDate,
    deliveryDate: input.deliveryDate,
    bagType: input.bagType,
    bagCategory: input.bagCategory,
    smallBags: input.smallBags,
    bigBags: input.bigBags,
    totalBags: input.totalBags,
    cycle0Rates: input.cycle0Rates,
    monthlyRateDoc: monthlyDoc,
    startCycleIndex: startIdx,
    firstEligibleCycleIndex: input.firstEligibleCycleIndex,
    hamaliRate: effHamali,
    isHamaliApplicable: isHamaliApp,
    isRatesInclusiveOfHamali: input.isRatesInclusiveOfHamali,
    hamaliAlreadySettled: input.hamaliAlreadySettled,
  }).totalRent;
}
