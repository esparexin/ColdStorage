import type mongoose from 'mongoose';
import {
  calculate3MAdditionalMonths,
  calculateMonthlyElapsedCycles,
  calculateOutwardSeasonalBreakdown,
  calculateRentAmount,
  type RentType,
} from '@cold-storage/contracts';
import { CommodityRateModel } from '../../../database/models/commodity-rate.model.js';
import {
  applyLifecycleOutwardAdjustment, deductImmediateRepackMonthlyCredit, type ActiveLifecycleOutwardHamaliState,
} from '../../common/hamali-resolution.js';
import { computeBoundaryMonthlyOutwardRent, resolveDeliverySeasonalPeriodRates } from './delivery-renewal-rates.helper.js';

export interface ComputeHybridDeliveryRentParams {
  grn: {
    date: Date;
    rentType: RentType;
    commodityId: string;
    bagPrice?: number | null;
  };
  withdrawnTotal: number;
  deliveryDate: Date;
  isSeasonalEval: boolean;
  effectiveHamaliRate: number | null;
  outwardState?: ActiveLifecycleOutwardHamaliState;
  bagCategory?: string | null;
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  excludePeriodKeys?: string[] | null;
  isRatesInclusiveOfHamali?: boolean;
  session: mongoose.ClientSession;
}

export async function computeHybridDeliveryRent(
  params: ComputeHybridDeliveryRentParams,
): Promise<{ expectedRentCharge: number; effectiveRates: { small: number; big: number }; hamaliIncludedInExpectedRent: boolean }> {
  const { grn, withdrawnTotal, deliveryDate, isSeasonalEval, effectiveHamaliRate, outwardState, session } = params;
  const isInclusive = params.isRatesInclusiveOfHamali ?? true;
  let sRate = params.seasonalBagPrice ?? params.bagPrice ?? grn.bagPrice ?? 0;
  let mRate = params.monthlyBagPrice ?? params.bagPrice ?? grn.bagPrice ?? 0;
  let preloadedMonthlyDoc: import('@cold-storage/contracts').RateVersionSnapshot | null | undefined;
  let preloadedSeasonalDoc: import('@cold-storage/contracts').RateVersionSnapshot | null | undefined;

  if (mRate === 0 && (grn.rentType === 'Monthly' || grn.rentType === 'Seasonal_3M' || isSeasonalEval)) {
    const monthlyRateDoc = await CommodityRateModel.findOne({
      commodityId: grn.commodityId,
      rentType: 'Monthly',
      isActive: true,
    }).session(session);
    preloadedMonthlyDoc = monthlyRateDoc ?? null;
    if (monthlyRateDoc) {
      mRate = monthlyRateDoc.smallRate;
    }
  }
  if (sRate === 0 && (grn.rentType === 'Seasonal' || grn.rentType === 'Seasonal_3M' || isSeasonalEval)) {
    const seasonalRateDoc = await CommodityRateModel.findOne({
      commodityId: grn.commodityId,
      rentType: 'Seasonal',
      isActive: true,
    }).session(session);
    preloadedSeasonalDoc = seasonalRateDoc ?? null;
    if (seasonalRateDoc) {
      sRate = seasonalRateDoc.smallRate;
    }
  }

  const hasExplicitSeasonalOverride =
    (typeof params.bagPrice === 'number' && params.bagPrice > 0) ||
    (typeof params.seasonalBagPrice === 'number' && params.seasonalBagPrice > 0);
  const hasExplicitMonthlyOverride =
    (typeof params.bagPrice === 'number' && params.bagPrice > 0) ||
    (typeof params.monthlyBagPrice === 'number' && params.monthlyBagPrice > 0);

  if (grn.rentType === 'Seasonal_3M') {
    const adj = outwardState
      ? applyLifecycleOutwardAdjustment({ outwardState, seasonalRates: { small: sRate, big: sRate }, effectiveHamaliRate })
      : { seasonalRates: { small: sRate, big: sRate }, hamaliRateForBreakdown: effectiveHamaliRate ?? undefined };
    const extraMonths = calculate3MAdditionalMonths(grn.date, deliveryDate);
    const baseRent = calculateRentAmount({ rentType: 'Seasonal_3M', bags: withdrawnTotal, bagCategory: params.bagCategory, bagPrice: adj.seasonalRates.small, rentMonths: 1 });
    const extraRent = extraMonths > 0 && !hasExplicitMonthlyOverride && preloadedMonthlyDoc?.rateHistory?.length
      ? await computeBoundaryMonthlyOutwardRent({
        commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate, bagCategory: params.bagCategory,
        smallBags: 0, bigBags: 0, totalBags: withdrawnTotal, cycle0Rates: { small: mRate, big: mRate, single: mRate },
        startCycleIndex: 3, session, preloadedMonthlyDoc,
      })
      : extraMonths > 0
      ? calculateRentAmount({ rentType: 'Monthly', bags: withdrawnTotal, bagCategory: params.bagCategory, bagPrice: mRate, rentMonths: extraMonths })
      : 0;
    const total = baseRent + extraRent;
    return { expectedRentCharge: total, effectiveRates: adj.seasonalRates, hamaliIncludedInExpectedRent: isInclusive && total > 0 };
  }

  if (isSeasonalEval) {
    const adj = outwardState
      ? applyLifecycleOutwardAdjustment({ outwardState, seasonalRates: { small: sRate, big: sRate }, effectiveHamaliRate })
      : { seasonalRates: { small: sRate, big: sRate }, hamaliRateForBreakdown: effectiveHamaliRate ?? undefined };
    const skipRenewalLookup = hasExplicitSeasonalOverride || hasExplicitMonthlyOverride;
    const periodRatesByKey = skipRenewalLookup
      ? undefined
      : await resolveDeliverySeasonalPeriodRates({
        commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate,
        fallbackMonthlyRates: { small: mRate, big: mRate }, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
        session, preloadedSeasonalDoc, preloadedMonthlyDoc,
      });
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: grn.date, deliveryDate, smallBags: withdrawnTotal, bigBags: 0,
      seasonalRates: adj.seasonalRates, monthlyRates: { small: mRate, big: mRate },
      excludePeriodKeys: params.excludePeriodKeys ?? undefined, hamaliRate: adj.hamaliRateForBreakdown,
      isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, periodRatesByKey,
    });
    return { expectedRentCharge: breakdown.totalRent, effectiveRates: adj.seasonalRates, hamaliIncludedInExpectedRent: breakdown.hamaliAmount === 0 };
  }

  const grossRent = hasExplicitMonthlyOverride
    ? calculateRentAmount({
        rentType: 'Monthly', bags: withdrawnTotal, bagCategory: params.bagCategory,
        bagPrice: mRate, rentMonths: calculateMonthlyElapsedCycles(grn.date, deliveryDate),
      })
    : await computeBoundaryMonthlyOutwardRent({
        commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate, bagCategory: params.bagCategory,
        smallBags: 0, bigBags: 0, totalBags: withdrawnTotal, cycle0Rates: { small: mRate, big: mRate, single: mRate },
        session, preloadedMonthlyDoc,
      });
  const expectedRentCharge = outwardState
    ? deductImmediateRepackMonthlyCredit({ grossRent, withdrawnTotal, outwardState, effectiveHamaliRate })
    : grossRent;
  return { expectedRentCharge, effectiveRates: { small: mRate, big: mRate }, hamaliIncludedInExpectedRent: isInclusive && expectedRentCharge > 0 };
}
