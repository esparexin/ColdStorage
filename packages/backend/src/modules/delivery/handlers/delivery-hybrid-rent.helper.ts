import type mongoose from 'mongoose';
import {
  calculate3MAdditionalMonths, calculateOutwardSeasonalBreakdown, calculateRentAmount,
  deriveHybridRateVisibility, deriveNetStorageRate, resolveCompletedMonthlyPreRepackCycles,
  resolveOutwardHybridAgreement, validateOutwardHybridRates,
  type HybridRenewal, type RentType,
} from '@cold-storage/contracts';
import { deductImmediateRepackMonthlyCredit, type ActiveLifecycleOutwardHamaliState } from '../../common/hamali-resolution.js';
import { computeBoundaryMonthlyOutwardRent } from './delivery-renewal-rates.helper.js';

export interface ComputeHybridDeliveryRentParams {
  originalDate?: Date;
  grn: {
    hybridRenewals?: HybridRenewal[]; hamaliRate?: number | null; date: Date; completedRentThrough?: Date | null;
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
  const { grn, withdrawnTotal, deliveryDate, isSeasonalEval, outwardState } = params;
  const originDate = params.originalDate ?? grn.date;
  const isInclusive = params.isRatesInclusiveOfHamali ?? true;
  const settled = Boolean(outwardState?.billedHamaliAlreadySettled);
  const hRate = outwardState?.billedHamaliRate && outwardState.billedHamaliRate > 0
    ? outwardState.billedHamaliRate
    : (params.effectiveHamaliRate ?? 0);
  const validationHamali = isInclusive ? (grn.hamaliRate ?? params.effectiveHamaliRate ?? 0) : 0;

  const manual = resolveOutwardHybridAgreement({ ...grn, date: originDate }, params);
  const visibility = deriveHybridRateVisibility({ rentType: grn.rentType, inwardDate: originDate, deliveryDate });
  const rateError = Object.values(validateOutwardHybridRates({
    ...visibility,
    seasonalBagPrice: manual.seasonalRate ?? manual.flatRate,
    monthlyBagPrice: manual.monthlyRate ?? manual.flatRate,
    bagPrice: manual.flatRate ?? manual.seasonalRate ?? manual.monthlyRate,
    hamaliRate: validationHamali,
    backendLabels: true,
  }))[0];
  if (rateError) throw new Error(rateError);

  const sRate = manual.seasonalRate ?? manual.flatRate ?? 0;
  const mRate = manual.monthlyRate ?? manual.flatRate ?? 0;

  if (grn.rentType === 'Seasonal_3M') {
    const paidCycles = resolveCompletedMonthlyPreRepackCycles(
      originDate, grn.completedRentThrough ?? outwardState?.repackMovementDate, deliveryDate,
    );
    const baseRate = settled && isInclusive && hRate > 0 ? deriveNetStorageRate(sRate, hRate) : sRate;
    const extraMonths = calculate3MAdditionalMonths(originDate, deliveryDate);
    const baseRent = paidCycles >= 3 ? 0 : calculateRentAmount({
      rentType: 'Seasonal_3M', bags: withdrawnTotal, bagType: 'Hybrid',
      bagCategory: params.bagCategory ?? 'Hybrid', bagPrice: baseRate, rentMonths: 1,
    });
    const extraRent = extraMonths > 0
      ? await computeBoundaryMonthlyOutwardRent({
        commodityId: grn.commodityId, inwardDate: originDate, deliveryDate, bagType: 'Hybrid',
        bagCategory: params.bagCategory ?? 'Hybrid', smallBags: 0, bigBags: 0, totalBags: withdrawnTotal,
        cycle0Rates: { small: mRate, big: mRate, single: mRate },
        startCycleIndex: Math.max(3, paidCycles), firstEligibleCycleIndex: settled ? 0 : paidCycles,
        hamaliRate: hRate, isHamaliApplicable: hRate > 0, isRatesInclusiveOfHamali: isInclusive,
        session: params.session, preloadedMonthlyDoc: null,
      })
      : 0;
    const total = Number((baseRent + extraRent).toFixed(2));
    return { expectedRentCharge: total, effectiveRates: { small: baseRate, big: baseRate }, hamaliIncludedInExpectedRent: isInclusive && total > 0 };
  }

  if (isSeasonalEval) {
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: grn.date, deliveryDate, smallBags: withdrawnTotal, bigBags: 0,
      seasonalRates: { small: sRate, big: sRate }, monthlyRates: { small: mRate, big: mRate },
      excludePeriodKeys: params.excludePeriodKeys ?? undefined,
      hamaliRate: hRate > 0 ? hRate : params.effectiveHamaliRate,
      isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
      hamaliAlreadySettled: settled,
    });
    return {
      expectedRentCharge: breakdown.totalRent,
      effectiveRates: { small: sRate, big: sRate },
      hamaliIncludedInExpectedRent: breakdown.hamaliAmount === 0,
    };
  }

  const monthlyStartIdx = resolveCompletedMonthlyPreRepackCycles(
    originDate, outwardState?.repackMovementDate ?? grn.completedRentThrough, deliveryDate,
  );
  const grossMonthlyCharge = await computeBoundaryMonthlyOutwardRent({
    commodityId: grn.commodityId, inwardDate: originDate, deliveryDate, bagType: 'Hybrid',
    bagCategory: params.bagCategory ?? 'Hybrid', smallBags: 0, bigBags: 0, totalBags: withdrawnTotal,
    cycle0Rates: { small: mRate, big: mRate, single: mRate },
    startCycleIndex: monthlyStartIdx, firstEligibleCycleIndex: monthlyStartIdx,
    hamaliRate: hRate > 0 ? hRate : params.effectiveHamaliRate,
    isHamaliApplicable: hRate > 0 ? true : (params.effectiveHamaliRate != null ? params.effectiveHamaliRate > 0 : undefined),
    isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali,
    hamaliAlreadySettled: monthlyStartIdx > 0
      ? settled
      : settled && outwardState?.generationMode !== 'GENERATE',
    session: params.session, preloadedMonthlyDoc: null,
  });
  const expectedRentCharge = monthlyStartIdx > 0 || !outwardState
    ? grossMonthlyCharge
    : deductImmediateRepackMonthlyCredit({
      grossRent: grossMonthlyCharge, withdrawnTotal, outwardState,
      effectiveHamaliRate: hRate > 0 ? hRate : params.effectiveHamaliRate,
    });
  return { expectedRentCharge, effectiveRates: { small: mRate, big: mRate }, hamaliIncludedInExpectedRent: isInclusive && expectedRentCharge > 0 };
}
