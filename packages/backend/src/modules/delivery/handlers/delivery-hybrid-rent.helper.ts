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

  if (mRate === 0 && (grn.rentType === 'Monthly' || grn.rentType === 'Seasonal_3M' || isSeasonalEval)) {
    const monthlyRateDoc = await CommodityRateModel.findOne({
      commodityId: grn.commodityId,
      rentType: 'Monthly',
      isActive: true,
    }).session(session);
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
    if (seasonalRateDoc) {
      sRate = seasonalRateDoc.smallRate;
    }
  }

  if (grn.rentType === 'Seasonal_3M') {
    const adj = outwardState
      ? applyLifecycleOutwardAdjustment({ outwardState, seasonalRates: { small: sRate, big: sRate }, effectiveHamaliRate })
      : { seasonalRates: { small: sRate, big: sRate }, hamaliRateForBreakdown: effectiveHamaliRate ?? undefined };
    const extraMonths = calculate3MAdditionalMonths(grn.date, deliveryDate);
    const baseRent = calculateRentAmount({ rentType: 'Seasonal_3M', bags: withdrawnTotal, bagCategory: params.bagCategory, bagPrice: adj.seasonalRates.small, rentMonths: 1 });
    const extraRent = extraMonths > 0 ? calculateRentAmount({ rentType: 'Monthly', bags: withdrawnTotal, bagCategory: params.bagCategory, bagPrice: mRate, rentMonths: extraMonths }) : 0;
    const total = baseRent + extraRent;
    return { expectedRentCharge: total, effectiveRates: adj.seasonalRates, hamaliIncludedInExpectedRent: isInclusive && total > 0 };
  }

  if (isSeasonalEval) {
    const adj = outwardState
      ? applyLifecycleOutwardAdjustment({ outwardState, seasonalRates: { small: sRate, big: sRate }, effectiveHamaliRate })
      : { seasonalRates: { small: sRate, big: sRate }, hamaliRateForBreakdown: effectiveHamaliRate ?? undefined };
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: grn.date, deliveryDate, smallBags: withdrawnTotal, bigBags: 0,
      seasonalRates: adj.seasonalRates, monthlyRates: { small: mRate, big: mRate },
      excludePeriodKeys: params.excludePeriodKeys ?? undefined, hamaliRate: adj.hamaliRateForBreakdown, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
    });
    return { expectedRentCharge: breakdown.totalRent, effectiveRates: adj.seasonalRates, hamaliIncludedInExpectedRent: breakdown.hamaliAmount === 0 };
  }

  const billableMonths = calculateMonthlyElapsedCycles(grn.date, deliveryDate);
  const grossRent = calculateRentAmount({ rentType: 'Monthly', bags: withdrawnTotal, bagCategory: params.bagCategory, bagPrice: mRate, rentMonths: billableMonths });
  const expectedRentCharge = outwardState
    ? deductImmediateRepackMonthlyCredit({ grossRent, withdrawnTotal, outwardState, effectiveHamaliRate })
    : grossRent;
  return { expectedRentCharge, effectiveRates: { small: mRate, big: mRate }, hamaliIncludedInExpectedRent: isInclusive && expectedRentCharge > 0 };
}
