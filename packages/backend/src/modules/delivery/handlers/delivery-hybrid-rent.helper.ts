import type mongoose from 'mongoose';
import { hybridSubscriptions, resolveHybridAgreement, type HybridRenewal, type RentType } from '@cold-storage/contracts';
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
  const stored = resolveHybridAgreement({ ...grn, date: params.originalDate ?? grn.date }, params);
  const manual = {
    seasonalRate: params.seasonalBagPrice ?? params.bagPrice ?? stored.seasonalRate,
    monthlyRate: params.monthlyBagPrice ?? params.bagPrice ?? stored.monthlyRate,
    flatRate: params.bagPrice ?? params.seasonalBagPrice ?? params.monthlyBagPrice ?? stored.flatRate,
  };
  const plan = hybridSubscriptions({
    ...grn, date: params.originalDate ?? grn.date,
    hamaliRate: params.isRatesInclusiveOfHamali === false ? 0 : grn.hamaliRate ?? embedded,
    completedRentThrough: grn.completedRentThrough ?? outwardState?.repackMovementDate,
  }, deliveryDate, manual, params.excludePeriodKeys ?? []);
  if (plan.error) throw new Error(plan.error);
  const rate = (grn.rentType === 'Seasonal_3M' ? plan.rows[0] : plan.active)?.rate ?? 0;
  const included = !settled && params.isRatesInclusiveOfHamali !== false;
  return {
    expectedRentCharge: plan.gross(withdrawnTotal, included ? embedded : 0),
    effectiveRates: { small: rate, big: rate }, hamaliIncludedInExpectedRent: included,
  };
}
