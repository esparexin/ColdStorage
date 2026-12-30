import type mongoose from 'mongoose';
import {
  calculate3MAdditionalMonths, calculateOutwardSeasonalBreakdown, calculateRentAmount,
  deriveHybridRateVisibility, deriveNetStorageRate, resolveCompletedMonthlyPreRepackCycles,
  resolveHybridPeriodRatesByKey, resolveHybridYearlyMonthlyRatesMap, resolveOutwardHybridAgreement,
  resolveOutwardStorageContext, resolveRepackedLockedPeriodKeys, validateOutwardHybridRates, validateYearlyHybridRates,
  type HybridRenewal, type PeriodRatesByKey, type RentType, type YearlyHybridRates,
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
  yearlyHybridRates?: YearlyHybridRates;
  excludePeriodKeys?: string[] | null;
  isRatesInclusiveOfHamali?: boolean;
  session: mongoose.ClientSession;
}

export async function computeHybridDeliveryRent(
  params: ComputeHybridDeliveryRentParams,
): Promise<{ expectedRentCharge: number; effectiveRates: { small: number; big: number }; hamaliIncludedInExpectedRent: boolean; periodRatesByKey?: PeriodRatesByKey }> {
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
  const effHamali = hRate > 0 ? hRate : params.effectiveHamaliRate;
  const lockedPeriodKeys = resolveRepackedLockedPeriodKeys({ ...grn, date: originDate });
  const preSettled = outwardState?.repackMovementDate ?? grn.completedRentThrough;
  const storageCtx = resolveOutwardStorageContext({ ...grn, date: isSeasonalEval ? grn.date : originDate }, isSeasonalEval, preSettled);
  const yrErr = validateYearlyHybridRates({
    rentType: grn.rentType, inwardDate: storageCtx.inwardDate, operationalDate: deliveryDate,
    completedRentThrough: storageCtx.completedRentThrough, excludePeriodKeys: params.excludePeriodKeys ?? undefined,
    baseSeasonalRate: sRate, baseMonthlyRate: mRate, yearlyHybridRates: params.yearlyHybridRates,
    lockedPeriodKeys, hamaliRate: validationHamali,
  });
  if (yrErr) throw new Error(`Hybrid rate invalid: ${yrErr}`);
  const yearlyMonthlyMap = params.yearlyHybridRates ? resolveHybridYearlyMonthlyRatesMap({
    rentType: grn.rentType, inwardDate: originDate, operationalDate: deliveryDate, completedRentThrough: preSettled,
    baseSeasonalRate: sRate, baseMonthlyRate: mRate, yearlyHybridRates: params.yearlyHybridRates, lockedPeriodKeys,
  }) : undefined;

  if (grn.rentType === 'Seasonal_3M') {
    const paidCycles = resolveCompletedMonthlyPreRepackCycles(originDate, preSettled, deliveryDate);
    const baseGross = yearlyMonthlyMap ? (sRate) : sRate;
    const baseRate = settled && isInclusive && hRate > 0 ? deriveNetStorageRate(baseGross, hRate) : baseGross;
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
        yearlyMonthlyRatesByYear: yearlyMonthlyMap, session: params.session, preloadedMonthlyDoc: null,
      }) : 0;
    const total = Number((baseRent + extraRent).toFixed(2));
    return { expectedRentCharge: total, effectiveRates: { small: baseRate, big: baseRate }, hamaliIncludedInExpectedRent: isInclusive && total > 0 };
  }

  if (isSeasonalEval) {
    const periodRatesByKey = resolveHybridPeriodRatesByKey({
      inwardDate: grn.date, operationalDate: deliveryDate, rentType: grn.rentType,
      excludePeriodKeys: params.excludePeriodKeys ?? undefined, baseSeasonalRate: sRate, baseMonthlyRate: mRate,
      yearlyHybridRates: params.yearlyHybridRates, lockedPeriodKeys, hamaliRate: effHamali,
      isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, hamaliAlreadySettled: settled,
    });
    const breakdown = calculateOutwardSeasonalBreakdown({
      inwardDate: grn.date, deliveryDate, smallBags: withdrawnTotal, bigBags: 0,
      seasonalRates: { small: sRate, big: sRate }, monthlyRates: { small: mRate, big: mRate },
      excludePeriodKeys: params.excludePeriodKeys ?? undefined, periodRatesByKey,
      hamaliRate: effHamali, isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, hamaliAlreadySettled: settled,
    });
    return {
      expectedRentCharge: breakdown.totalRent, effectiveRates: { small: sRate, big: sRate },
      hamaliIncludedInExpectedRent: breakdown.hamaliAmount === 0, periodRatesByKey,
    };
  }

  const monthlyStartIdx = resolveCompletedMonthlyPreRepackCycles(originDate, preSettled, deliveryDate);
  const grossMonthlyCharge = await computeBoundaryMonthlyOutwardRent({
    commodityId: grn.commodityId, inwardDate: originDate, deliveryDate, bagType: 'Hybrid',
    bagCategory: params.bagCategory ?? 'Hybrid', smallBags: 0, bigBags: 0, totalBags: withdrawnTotal,
    cycle0Rates: { small: mRate, big: mRate, single: mRate }, startCycleIndex: monthlyStartIdx, firstEligibleCycleIndex: monthlyStartIdx,
    hamaliRate: effHamali, isHamaliApplicable: hRate > 0 ? true : (params.effectiveHamaliRate != null ? params.effectiveHamaliRate > 0 : undefined),
    isRatesInclusiveOfHamali: params.isRatesInclusiveOfHamali, yearlyMonthlyRatesByYear: yearlyMonthlyMap,
    hamaliAlreadySettled: monthlyStartIdx > 0 ? settled : settled && outwardState?.generationMode !== 'GENERATE',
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
