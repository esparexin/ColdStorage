import { readHybridHamali } from '../../common/hybrid-hamali.helper.js';
import type mongoose from 'mongoose';
import {
  hasHybridAgreement, hybridSubscriptions, type Grn,
  calculate3MAdditionalMonths,
  calculateBoundaryMonthlySubscription,
  calculateOutwardSeasonalBreakdown,
  calculateRentAmount,
  deriveNetStorageRate,
  resolveCompletedMonthlyPreRepackCycles,
  resolveSeasonalElapsedPeriods,
  validateSubscriptionRateAboveHamali,
  type RentType,
} from '@cold-storage/contracts';
import {
  deductImmediateRepackMonthlyCredit,
  type ActiveLifecycleOutwardHamaliState,
} from '../../common/hamali-resolution.js';

export interface ComputeHybridDeliveryRentParams {
  grn: Partial<Pick<Grn, 'facilityId' | 'hamaliRate' | 'activeHamaliRate' | 'activeMovementId' | 'hybridRenewals' | 'completedRentThrough'>> & {
    date: Date;
    rentType: RentType;
    commodityId: string;
    bagType?: string | null;
    bagPrice?: number | null;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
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
  const { grn, withdrawnTotal, deliveryDate, isSeasonalEval, effectiveHamaliRate, outwardState } = params;
  const isInclusive = params.isRatesInclusiveOfHamali ?? true;
  const isGrnHybrid = grn.bagType === 'Hybrid';
  // Only a persisted manual Hybrid agreement uses dated subscription pricing.
  // Legacy dispatches with no inward agreement retain their existing handling.
  if (grn.facilityId && hasHybridAgreement(grn)) {
    const settled = Boolean(outwardState?.billedHamaliAlreadySettled);
    const releaseRate = settled ? 0 : await readHybridHamali(grn.commodityId, deliveryDate, params.session);
    const price = hybridSubscriptions(grn, deliveryDate, params.excludePeriodKeys ?? [])
      .outward(withdrawnTotal, releaseRate);
    // Downstream share and challan snapshot both read this transaction-local lean
    // GRN. Keep the original agreement in storage and do not write the GRN here.
    if (!settled) {
      if (grn.activeMovementId) grn.activeHamaliRate = releaseRate;
      else grn.hamaliRate = releaseRate;
    }
    return price;
  }
  const sRate = params.seasonalBagPrice
    ?? params.bagPrice
    ?? (grn.rentType !== 'Monthly' ? grn.bagPrice : undefined)
    ?? (isGrnHybrid ? grn.smallBagPrice : undefined)
    ?? 0;
  const mRate = params.monthlyBagPrice
    ?? params.bagPrice
    ?? (grn.rentType === 'Monthly' ? grn.bagPrice : undefined)
    ?? (isGrnHybrid ? grn.bigBagPrice : undefined)
    ?? 0;

  const settled = Boolean(outwardState?.billedHamaliAlreadySettled);
  const hRate = outwardState?.billedHamaliRate && outwardState.billedHamaliRate > 0
    ? outwardState.billedHamaliRate
    : (effectiveHamaliRate ?? 0);

  if (grn.rentType === 'Seasonal_3M') {
    if (sRate <= 0) throw new Error('Hybrid seasonal rate (seasonalBagPrice or bagPrice) is required');
    const sErr = validateSubscriptionRateAboveHamali(sRate, hRate, 'Hybrid seasonal rate');
    if (sErr) throw new Error(sErr);
    const extraMonths = calculate3MAdditionalMonths(grn.date, deliveryDate);
    if (extraMonths > 0) {
      if (mRate <= 0) throw new Error('Hybrid monthly rate (monthlyBagPrice or bagPrice) is required');
      const mErr = validateSubscriptionRateAboveHamali(mRate, hRate, 'Hybrid monthly rate');
      if (mErr) throw new Error(mErr);
    }
    const baseRate = settled && isInclusive && hRate > 0 ? deriveNetStorageRate(sRate, hRate) : sRate;
    const baseRent = calculateRentAmount({ rentType: 'Seasonal_3M', bags: withdrawnTotal, bagCategory: params.bagCategory, bagPrice: baseRate, rentMonths: 1 });
    const extraRent = extraMonths > 0
      ? calculateBoundaryMonthlySubscription({
          inwardDate: grn.date, deliveryDate, bagCategory: params.bagCategory,
          smallBags: 0, bigBags: 0, totalBags: withdrawnTotal,
          cycle0Rates: { small: mRate, big: mRate, single: mRate }, startCycleIndex: 3,
          hamaliRate: hRate, isHamaliApplicable: hRate > 0, isRatesInclusiveOfHamali: isInclusive,
        }).totalRent
      : 0;
    const total = Number((baseRent + extraRent).toFixed(2));
    return { expectedRentCharge: total, effectiveRates: { small: baseRate, big: baseRate }, hamaliIncludedInExpectedRent: isInclusive && total > 0 };
  }

  if (isSeasonalEval) {
    const elapsed = resolveSeasonalElapsedPeriods(grn.date, deliveryDate)
      .filter((p) => !params.excludePeriodKeys?.includes(p.key));
    const needsSeason = elapsed.some((p) => p.period === 'SEASON');
    const needsMonthly = elapsed.some((p) => p.period !== 'SEASON');
    if (needsSeason && sRate <= 0) throw new Error('Hybrid seasonal rate (seasonalBagPrice or bagPrice) is required');
    if (needsMonthly && mRate <= 0) throw new Error('Hybrid monthly rate (monthlyBagPrice or bagPrice) is required');
    if (needsSeason) {
      const sErr = validateSubscriptionRateAboveHamali(sRate, hRate, 'Hybrid seasonal rate');
      if (sErr) throw new Error(sErr);
    }
    if (needsMonthly) {
      const mErr = validateSubscriptionRateAboveHamali(mRate, hRate, 'Hybrid monthly rate');
      if (mErr) throw new Error(mErr);
    }
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: grn.date, deliveryDate, smallBags: withdrawnTotal, bigBags: 0,
      seasonalRates: { small: sRate, big: sRate }, monthlyRates: { small: mRate, big: mRate },
      excludePeriodKeys: params.excludePeriodKeys ?? undefined,
      hamaliRate: hRate, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
      hamaliAlreadySettled: settled,
    });
    return { expectedRentCharge: breakdown.totalRent, effectiveRates: { small: sRate, big: sRate }, hamaliIncludedInExpectedRent: (breakdown.includedHamaliAmount ?? 0) > 0 };
  }

  if (mRate <= 0) throw new Error('Hybrid monthly rate (monthlyBagPrice or bagPrice) is required');
  const mErr = validateSubscriptionRateAboveHamali(mRate, hRate, 'Hybrid monthly rate');
  if (mErr) throw new Error(mErr);
  const monthlyStartIdx = resolveCompletedMonthlyPreRepackCycles(
    grn.date,
    outwardState?.repackMovementDate,
    deliveryDate,
  );
  const grossRent = calculateBoundaryMonthlySubscription({
    inwardDate: grn.date, deliveryDate, bagCategory: params.bagCategory,
    smallBags: 0, bigBags: 0, totalBags: withdrawnTotal,
    cycle0Rates: { small: mRate, big: mRate, single: mRate },
    startCycleIndex: monthlyStartIdx, firstEligibleCycleIndex: monthlyStartIdx,
    hamaliRate: hRate, isHamaliApplicable: hRate > 0, isRatesInclusiveOfHamali: isInclusive,
    hamaliAlreadySettled: monthlyStartIdx > 0
      ? settled
      : settled && outwardState?.generationMode !== 'GENERATE',
  }).totalRent;
  const expectedRentCharge = monthlyStartIdx === 0 && outwardState
    ? deductImmediateRepackMonthlyCredit({ grossRent, withdrawnTotal, outwardState, effectiveHamaliRate: hRate })
    : grossRent;
  return { expectedRentCharge, effectiveRates: { small: mRate, big: mRate }, hamaliIncludedInExpectedRent: isInclusive && expectedRentCharge > 0 };
}
