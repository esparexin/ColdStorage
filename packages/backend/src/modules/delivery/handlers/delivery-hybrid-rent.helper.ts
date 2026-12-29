import type mongoose from 'mongoose';
import {
  deriveHybridRateVisibility, hybridSubscriptions, resolveOutwardHybridAgreement, validateOutwardHybridRates,
  type HybridRenewal, type RentType,
} from '@cold-storage/contracts';
import type { ActiveLifecycleOutwardHamaliState } from '../../common/hamali-resolution.js';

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
  const { grn, withdrawnTotal, deliveryDate, outwardState } = params;
  const settled = outwardState?.billedHamaliAlreadySettled;
  const embedded = params.effectiveHamaliRate ?? 0;
  const originDate = params.originalDate ?? grn.date;
  const hamali = params.isRatesInclusiveOfHamali === false ? 0 : grn.hamaliRate ?? embedded;
  const manual = resolveOutwardHybridAgreement({ ...grn, date: originDate }, params);
  const plan = hybridSubscriptions({
    ...grn, date: originDate,
    hamaliRate: hamali,
    completedRentThrough: grn.completedRentThrough ?? outwardState?.repackMovementDate,
  }, deliveryDate, manual, params.excludePeriodKeys ?? []);
  if (plan.error) throw new Error(plan.error);
  const visibility = deriveHybridRateVisibility({ rentType: grn.rentType, inwardDate: originDate, deliveryDate });
  const rateError = Object.values(validateOutwardHybridRates({
    ...visibility,
    seasonalBagPrice: manual.seasonalRate ?? manual.flatRate,
    monthlyBagPrice: manual.monthlyRate ?? manual.flatRate,
    bagPrice: manual.flatRate ?? manual.seasonalRate ?? manual.monthlyRate,
    hamaliRate: hamali,
    backendLabels: true,
  }))[0];
  if (rateError) throw new Error(rateError);
  const rate = (grn.rentType === 'Seasonal_3M' ? plan.rows[0] : plan.active)?.rate ?? 0;
  const included = !settled && params.isRatesInclusiveOfHamali !== false;
  return {
    expectedRentCharge: plan.gross(withdrawnTotal, included ? embedded : 0),
    effectiveRates: { small: rate, big: rate }, hamaliIncludedInExpectedRent: included,
  };
}
