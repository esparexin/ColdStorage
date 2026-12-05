import type mongoose from 'mongoose';
import {
  calculate3MAdditionalMonths, calculateOutwardSeasonalBreakdown,
  calculateRentAmount, isHybridBagCategory, resolveCommodityRateAtDate,
  resolveOutwardRates, resolveSeasonalElapsedPeriods,
  shouldEvaluateSeasonalBreakdown,
  type BagComposition, type RentType,
} from '@cold-storage/contracts';
import { CommodityRateModel } from '../../../database/models/commodity-rate.model.js';
import {
  applyLifecycleOutwardAdjustment, deductImmediateRepackMonthlyCredit, resolveOutwardLifecycleContext,
} from '../../common/hamali-resolution.js';
import { computeHybridDeliveryRent } from './delivery-hybrid-rent.helper.js';
import { computeBoundaryMonthlyOutwardRent, resolveDeliverySeasonalPeriodRates } from './delivery-renewal-rates.helper.js';

export interface ComputeDeliveryRentParams {
  grn: {
    id: string;
    grnNumber?: string;
    date: Date;
    rentType: RentType;
    commodityId: string;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
    bagPrice?: number | null;
    hamaliRate?: number | null;
  };
  withdrawal: BagComposition;
  quantity?: number | null;
  deliveryDate: Date;
  session: mongoose.ClientSession;
  bagType?: string | null; bagCategory?: string | null;
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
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
 * Rate hierarchy (D2): GRN agreed rates win outright; else the active
 * controller row for the period kind; else the canonical 10/15 reference with
 * a warn log so the fallback is auditable instead of silent. Legacy and
 * rate-unconfigured lots keep billing exactly as before.
 */
export async function computeExpectedDeliveryRent(
  params: ComputeDeliveryRentParams,
): Promise<{ expectedRentCharge: number; effectiveRates: { small: number; big: number }; hamaliIncludedInExpectedRent: boolean }> {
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

  const lifecycleCtx = await resolveOutwardLifecycleContext({ grnId: grn.id, session });
  const effectiveHamaliRate: number | null = lifecycleCtx.hamaliRateOverride ?? (typeof grn.hamaliRate === 'number' ? grn.hamaliRate : null);

  if (isHybrid) {
    return computeHybridDeliveryRent({
      grn, withdrawnTotal, deliveryDate, isSeasonalEval, effectiveHamaliRate, outwardState: lifecycleCtx.outwardState,
      bagCategory: params.bagCategory, bagPrice: params.bagPrice, seasonalBagPrice: params.seasonalBagPrice,
      monthlyBagPrice: params.monthlyBagPrice, excludePeriodKeys: params.excludePeriodKeys, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, session,
    });
  }

  const effectiveRates = resolveOutwardRates(grn.rentType, {
    smallBagPrice: grn.smallBagPrice,
    bigBagPrice: grn.bigBagPrice,
    bagPrice: grn.bagPrice,
  });

  if (isSeasonalEval || grn.rentType === 'Seasonal_3M') {
    const isMonthlyTransition = grn.rentType === 'Monthly';
    const hasNoAgreedRates = grn.smallBagPrice == null && grn.bigBagPrice == null && grn.bagPrice == null;
    const seasonalRateDoc = (hasNoAgreedRates || isMonthlyTransition)
      ? await CommodityRateModel.findOne({ commodityId: grn.commodityId, rentType: 'Seasonal', isActive: true }).session(session)
      : null;
    const needsMonthly = grn.rentType === 'Seasonal_3M'
      ? calculate3MAdditionalMonths(grn.date, deliveryDate) > 0
      : resolveSeasonalElapsedPeriods(grn.date, deliveryDate).some((p) => p.period !== 'SEASON');
    if ((hasNoAgreedRates || isMonthlyTransition) && !seasonalRateDoc) {
      throw new Error(`Cannot price outward delivery for GRN '${grn.grnNumber ?? grn.id}': no agreed rates and no active Seasonal controller rate`);
    }

    const seasonalRates = seasonalRateDoc ? { small: seasonalRateDoc.smallRate, big: seasonalRateDoc.bigRate } : effectiveRates;
    const monthlyRateDoc = await CommodityRateModel.findOne({ commodityId: grn.commodityId, rentType: 'Monthly', isActive: true }).session(session);
    if (needsMonthly && hasNoAgreedRates && !monthlyRateDoc) {
      throw new Error(`Cannot price outward delivery for GRN '${grn.grnNumber ?? grn.id}': January/February billing requires an active Monthly controller rate`);
    }

    const monthlyRates = isMonthlyTransition && !hasNoAgreedRates
      ? effectiveRates
      : monthlyRateDoc
      ? { small: monthlyRateDoc.smallRate, big: monthlyRateDoc.bigRate }
      : seasonalRates;

    if (grn.rentType === 'Seasonal_3M') {
      const adj = applyLifecycleOutwardAdjustment({ outwardState: lifecycleCtx.outwardState, seasonalRates, effectiveHamaliRate });
      const extraMonths = calculate3MAdditionalMonths(grn.date, deliveryDate);
      const baseRent = calculateRentAmount({
        rentType: 'Seasonal_3M', bags: withdrawnTotal, bagType: 'S+B', smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags,
        smallBagPrice: adj.seasonalRates.small, bigBagPrice: adj.seasonalRates.big, rentMonths: 1,
      });
      const extraRent = extraMonths > 0
        ? await computeBoundaryMonthlyOutwardRent({
          commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate, bagType: 'S+B',
          smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags, totalBags: withdrawnTotal,
          cycle0Rates: monthlyRates, startCycleIndex: 3, session, preloadedMonthlyDoc: monthlyRateDoc,
        })
        : 0;
      const total = baseRent + extraRent;
      return { expectedRentCharge: total, effectiveRates: adj.seasonalRates, hamaliIncludedInExpectedRent: isInclusive && total > 0 };
    }

    const adj = applyLifecycleOutwardAdjustment({ outwardState: lifecycleCtx.outwardState, seasonalRates, effectiveHamaliRate });
    const periodRatesByKey = await resolveDeliverySeasonalPeriodRates({
      commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate,
      fallbackMonthlyRates: monthlyRates, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
      session, preloadedMonthlyDoc: monthlyRateDoc,
    });
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: grn.date, deliveryDate, smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags,
      seasonalRates: adj.seasonalRates, monthlyRates, excludePeriodKeys: params.excludePeriodKeys ?? undefined,
      hamaliRate: adj.hamaliRateForBreakdown, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
      periodRatesByKey,
    });

    return { expectedRentCharge: breakdown.totalRent, effectiveRates: adj.seasonalRates, hamaliIncludedInExpectedRent: breakdown.hamaliAmount === 0 };
  }

  const hasAgreedRates = grn.smallBagPrice != null || grn.bigBagPrice != null || grn.bagPrice != null;
  const monthlyRateDoc = hasAgreedRates
    ? null
    : await CommodityRateModel.findOne({ commodityId: grn.commodityId, rentType: 'Monthly', isActive: true }).session(session);
  if (!hasAgreedRates && !monthlyRateDoc) {
    throw new Error(
      `Cannot price outward delivery for GRN '${grn.grnNumber ?? grn.id}': no agreed rates and no active Monthly controller rate`,
    );
  }

  const resolvedInitialMonthly = monthlyRateDoc ? resolveCommodityRateAtDate(monthlyRateDoc, grn.date) : null;
  const monthlyEffectiveRates = resolvedInitialMonthly
    ? { small: resolvedInitialMonthly.smallRate, big: resolvedInitialMonthly.bigRate }
    : effectiveRates;

  const grossMonthlyCharge = await computeBoundaryMonthlyOutwardRent({
    commodityId: grn.commodityId, inwardDate: grn.date, deliveryDate, bagType: 'S+B',
    smallBags: withdrawal.smallBags, bigBags: withdrawal.bigBags, totalBags: withdrawnTotal,
    cycle0Rates: monthlyEffectiveRates, session, ...(monthlyRateDoc ? { preloadedMonthlyDoc: monthlyRateDoc } : {}),
  });
  const expectedRentCharge = deductImmediateRepackMonthlyCredit({
    grossRent: grossMonthlyCharge, withdrawnTotal, outwardState: lifecycleCtx.outwardState, effectiveHamaliRate,
  });

  return { expectedRentCharge, effectiveRates: monthlyEffectiveRates, hamaliIncludedInExpectedRent: isInclusive && expectedRentCharge > 0 };
}
