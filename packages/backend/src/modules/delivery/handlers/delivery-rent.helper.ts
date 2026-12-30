import type mongoose from 'mongoose';
import {
  calculate3MAdditionalMonths, calculateOutwardSeasonalBreakdown,
  calculateRentAmount, deriveNetStorageRate, isHybridBagCategory, resolveInitialSubscriptionRates,
  resolveCompletedMonthlyPreRepackCycles, resolveOutwardRates, resolveOutwardStorageContext,
  subscriptionRateGap, resolveCalendarPeriodRates, shouldEvaluateSeasonalBreakdown,
  type BagComposition, type RentType,
} from '@cold-storage/contracts';
import { CommodityRateModel } from '../../../database/models/commodity-rate.model.js';
import {
  deductImmediateRepackMonthlyCredit, resolveOutwardLifecycleContext,
} from '../../common/hamali-resolution.js';
import { computeHybridDeliveryRent } from './delivery-hybrid-rent.helper.js';
import { computeBoundaryMonthlyOutwardRent } from './delivery-renewal-rates.helper.js';

export interface ComputeDeliveryRentParams {
  grn: {
    id: string;
    grnNumber?: string;
    hybridRenewals?: import('@cold-storage/contracts').HybridRenewal[];
    date: Date; completedRentThrough?: Date | null;
    rentType: RentType;
    commodityId: string;
    bagType?: string | null;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
    bagPrice?: number | null;
    hamaliRate?: number | null;
    hamaliAmount?: number | null;
  };
  withdrawal: BagComposition;
  quantity?: number | null;
  deliveryDate: Date;
  session: mongoose.ClientSession;
  bagType?: string | null; bagCategory?: string | null;
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  yearlyHybridRates?: import('@cold-storage/contracts').YearlyHybridRates | null;
  /** Elapsed-period keys already billed via finalized extensions; skipped to prevent double-count. */
  excludePeriodKeys?: string[] | null;
  isRatesInclusiveOfHamali?: boolean;
}

/**
 * Calculates the expected rent charge for outward delivery.
 * For Seasonal rent, computes multi-period elapsed seasons and extensions:
 * - March-December: Full season rate
 * - January & February: Monthly rate from Commodity Rate Table (or manual monthlyBagPrice for Hybrid)
 * - March 1 renewals: Full renewal rate (Option A Standard Seasonal Rule)
 *
 * Calendar pricing uses the GRN agreement and dated controller history.
 */
export async function computeExpectedDeliveryRent(
  params: ComputeDeliveryRentParams,
): Promise<{ expectedRentCharge: number; effectiveRates: { small: number; big: number }; hamaliIncludedInExpectedRent: boolean; hamaliAlreadySettled?: boolean }> {
  const { grn, withdrawal, deliveryDate, session } = params;
  const isInclusive = params.isRatesInclusiveOfHamali ?? true;
  const isHybrid = params.bagType === 'Hybrid' || isHybridBagCategory(params.bagCategory);
  const withdrawnTotal =
    isHybrid && typeof params.quantity === 'number' && params.quantity > 0
      ? params.quantity
      : withdrawal.smallBags + withdrawal.bigBags;

  const isSeasonalEval = shouldEvaluateSeasonalBreakdown({
    rentType: grn.rentType,
    inwardDate: grn.date,
    deliveryDate,
  });

  const lifecycleCtx = await resolveOutwardLifecycleContext({
    grnId: grn.id, hamaliRate: grn.hamaliRate, hamaliAmount: grn.hamaliAmount, session,
  });
  if (grn.completedRentThrough) lifecycleCtx.outwardState.repackMovementDate = grn.completedRentThrough;
  const seasonalStart = resolveOutwardStorageContext(grn, isSeasonalEval).inwardDate;
  const effectiveHamaliRate: number | null = lifecycleCtx.hamaliRateOverride ?? (grn.hamaliAmount === 0 ? 0 : (typeof grn.hamaliRate === 'number' ? grn.hamaliRate : null));
  const hamaliAlreadySettled = lifecycleCtx.outwardState.billedHamaliAlreadySettled;

  if (isHybrid) {
    const hybrid = await computeHybridDeliveryRent({
      originalDate: grn.date, grn: { ...grn, date: seasonalStart }, withdrawnTotal, deliveryDate, isSeasonalEval, effectiveHamaliRate, outwardState: lifecycleCtx.outwardState,
      bagCategory: params.bagCategory, bagPrice: params.bagPrice, seasonalBagPrice: params.seasonalBagPrice,
      monthlyBagPrice: params.monthlyBagPrice, yearlyHybridRates: params.yearlyHybridRates ?? undefined,
      excludePeriodKeys: params.excludePeriodKeys, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, session,
    });
    return { ...hybrid, hamaliAlreadySettled };
  }

  const effectiveRates = resolveOutwardRates(grn.rentType, {
    smallBagPrice: grn.smallBagPrice,
    bigBagPrice: grn.bigBagPrice,
    bagPrice: grn.bagPrice,
  });

  if (isSeasonalEval || grn.rentType === 'Seasonal_3M') {
    const isMonthlyTransition = grn.rentType === 'Monthly';
    const hasNoAgreedRates = grn.smallBagPrice == null && grn.bigBagPrice == null && grn.bagPrice == null;
    const seasonalRateDoc = (hasNoAgreedRates || isMonthlyTransition || grn.rentType === 'Seasonal')
      ? await CommodityRateModel.findOne({ commodityId: grn.commodityId, rentType: 'Seasonal', isActive: true }).session(session)
      : null;
    const seasonalRates = grn.rentType === 'Seasonal_3M'
      ? resolveInitialSubscriptionRates(grn, seasonalRateDoc, effectiveHamaliRate, isInclusive) ?? effectiveRates
      : seasonalRateDoc && (hasNoAgreedRates || isMonthlyTransition) ? { small: seasonalRateDoc.smallRate, big: seasonalRateDoc.bigRate } : effectiveRates;
    const monthlyRateDoc = await CommodityRateModel.findOne({ commodityId: grn.commodityId, rentType: 'Monthly', isActive: true }).session(session);
    const gap = subscriptionRateGap(grn, deliveryDate, { seasonal: seasonalRateDoc, monthly: monthlyRateDoc }, params.excludePeriodKeys ?? []);
    if (gap) throw new Error(gap);
    const monthlyRates = isMonthlyTransition && !hasNoAgreedRates
      ? effectiveRates
      : monthlyRateDoc
      ? { small: monthlyRateDoc.smallRate, big: monthlyRateDoc.bigRate }
      : seasonalRates;
    const hRate = lifecycleCtx.outwardState.billedHamaliRate > 0 ? lifecycleCtx.outwardState.billedHamaliRate : (effectiveHamaliRate ?? 0);

    if (grn.rentType === 'Seasonal_3M') {
      const paidCycles = resolveCompletedMonthlyPreRepackCycles(grn.date, grn.completedRentThrough, deliveryDate);
      const baseRates = hamaliAlreadySettled && isInclusive && hRate > 0
        ? { small: deriveNetStorageRate(seasonalRates.small, hRate), big: deriveNetStorageRate(seasonalRates.big, hRate) }
        : seasonalRates;
      const extraMonths = calculate3MAdditionalMonths(grn.date, deliveryDate);
      const baseRent = paidCycles >= 3 ? 0 : calculateRentAmount({
        rentType: 'Seasonal_3M', bags: withdrawnTotal, bagType: 'S+B', smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags,
        smallBagPrice: baseRates.small, bigBagPrice: baseRates.big, rentMonths: 1,
      });
      const extraRent = extraMonths > 0
        ? await computeBoundaryMonthlyOutwardRent({
          commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate, bagType: 'S+B',
          smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags, totalBags: withdrawnTotal,
          cycle0Rates: monthlyRates, startCycleIndex: Math.max(3, paidCycles), firstEligibleCycleIndex: hamaliAlreadySettled ? 0 : paidCycles, hamaliRate: hRate, isHamaliApplicable: hRate > 0,
          isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, session, preloadedMonthlyDoc: monthlyRateDoc,
        })
        : 0;
      const total = Number((baseRent + extraRent).toFixed(2));
      return { expectedRentCharge: total, effectiveRates: baseRates, hamaliIncludedInExpectedRent: isInclusive && total > 0, hamaliAlreadySettled };
    }

    const periodRatesByKey = resolveCalendarPeriodRates({
      grn, inwardDate: seasonalStart, deliveryDate, seasonalRateDoc, monthlyRateDoc,
      fallbackMonthlyRates: monthlyRates, isRatesInclusiveOfHamali: isInclusive,
      hamaliAlreadySettled, dispatchHamali: hRate, isHamaliApplicable: hRate > 0,
    });
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: seasonalStart, deliveryDate, smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags,
      seasonalRates, monthlyRates, excludePeriodKeys: params.excludePeriodKeys ?? undefined,
      hamaliRate: hRate > 0 ? hRate : effectiveHamaliRate, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
      hamaliAlreadySettled, periodRatesByKey,
    });

    return { expectedRentCharge: breakdown.totalRent, effectiveRates: seasonalRates, hamaliIncludedInExpectedRent: breakdown.hamaliAmount === 0, hamaliAlreadySettled };
  }

  const monthlyRateDoc = await CommodityRateModel.findOne({ commodityId: grn.commodityId, rentType: 'Monthly', isActive: true }).session(session);
  const gap = subscriptionRateGap(grn, deliveryDate, { monthly: monthlyRateDoc });
  if (gap) throw new Error(gap);
  const monthlyEffectiveRates = resolveInitialSubscriptionRates(grn, monthlyRateDoc, effectiveHamaliRate, isInclusive) ?? effectiveRates;
  const hRate = lifecycleCtx.outwardState.billedHamaliRate > 0 ? lifecycleCtx.outwardState.billedHamaliRate : effectiveHamaliRate;

  const monthlyStartIdx = resolveCompletedMonthlyPreRepackCycles(
    grn.date,
    lifecycleCtx.outwardState.repackMovementDate,
    deliveryDate,
  );
  const grossMonthlyCharge = await computeBoundaryMonthlyOutwardRent({
    commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate, bagType: 'S+B',
    smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags, totalBags: withdrawnTotal,
    cycle0Rates: monthlyEffectiveRates, startCycleIndex: monthlyStartIdx, firstEligibleCycleIndex: monthlyStartIdx,
    hamaliRate: hRate, isHamaliApplicable: hRate != null ? hRate > 0 : undefined,
    isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
    hamaliAlreadySettled: monthlyStartIdx > 0
      ? hamaliAlreadySettled
      : hamaliAlreadySettled && lifecycleCtx.outwardState.generationMode !== 'GENERATE',
    session, ...(monthlyRateDoc ? { preloadedMonthlyDoc: monthlyRateDoc } : {}),
  });
  const expectedRentCharge = monthlyStartIdx > 0
    ? grossMonthlyCharge
    : deductImmediateRepackMonthlyCredit({
      grossRent: grossMonthlyCharge, withdrawnTotal, outwardState: lifecycleCtx.outwardState, effectiveHamaliRate: hRate,
    });

  return { expectedRentCharge, effectiveRates: monthlyEffectiveRates, hamaliIncludedInExpectedRent: isInclusive && expectedRentCharge > 0, hamaliAlreadySettled };
}
