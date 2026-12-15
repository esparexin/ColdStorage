import {
  HYBRID_RATE_REQUIRED_MESSAGE, hasHybridAgreement,
  isHybridBagCategory,
  resolveEffectiveGrnRentType,
  resolveInclusiveNetStorageRent,
  type RentType,
} from '@cold-storage/contracts';
import { commodityRateService } from '../commodities/commodity-rate.service.js';
import {
  computeExpectedDeliveryRent,
  type ComputeDeliveryRentParams,
} from '../delivery/handlers/delivery-rent.helper.js';

export interface ComputeMovementHistoricalNetRentParams extends ComputeDeliveryRentParams {
  hamaliShare: number;
}

export interface ResolvedHybridRatesResult {
  seasonalRate: number | null;
  monthlyRate: number | null;
  flatRate: number | null;
}

/**
 * Resolves Hybrid seasonal/monthly rates cleanly in precedence order:
 * explicit override -> already-Hybrid GRN historical rate -> active centralized CommodityRate.
 * Rejects missing applicable rates so unconfigured Hybrid lots never fall back silently to zero.
 */
export async function resolveCentralizedHybridRates(params: {
  commodityId: string;
  grn: {
    bagType: string;
    rentType: RentType;
    date: Date | string;
    bagPrice?: number | null;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
  };
  asOfDate: Date;
  explicitBagPrice?: number | null;
  explicitSeasonalBagPrice?: number | null;
  explicitMonthlyBagPrice?: number | null;
}): Promise<ResolvedHybridRatesResult> {
  const { commodityId, grn, asOfDate, explicitBagPrice, explicitSeasonalBagPrice, explicitMonthlyBagPrice } = params;
  const wasHybrid = isHybridBagCategory(grn.bagType);
  const storedFlat = wasHybrid && typeof grn.bagPrice === 'number' && grn.bagPrice > 0 ? grn.bagPrice : null;
  if (storedFlat != null && hasHybridAgreement(grn)) return { flatRate: storedFlat, seasonalRate: grn.smallBagPrice ?? null, monthlyRate: grn.bigBagPrice ?? null };
  const storedSeasonal = wasHybrid && typeof grn.smallBagPrice === 'number' && grn.smallBagPrice > 0 ? grn.smallBagPrice : null;
  const storedMonthly = wasHybrid && typeof grn.bigBagPrice === 'number' && grn.bigBagPrice > 0 ? grn.bigBagPrice : null;

  const effectiveRentType = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate });
  let seasonalRate = (explicitSeasonalBagPrice && explicitSeasonalBagPrice > 0 ? explicitSeasonalBagPrice : null)
    ?? (explicitBagPrice && explicitBagPrice > 0 ? explicitBagPrice : null)
    ?? storedSeasonal
    ?? (effectiveRentType !== 'Monthly' ? storedFlat : null);
  let monthlyRate = (explicitMonthlyBagPrice && explicitMonthlyBagPrice > 0 ? explicitMonthlyBagPrice : null)
    ?? (explicitBagPrice && explicitBagPrice > 0 ? explicitBagPrice : null)
    ?? storedMonthly
    ?? (effectiveRentType === 'Monthly' ? storedFlat : null);

  if (seasonalRate == null) {
    const sPair = await commodityRateService.resolvePeriodPair(commodityId, 'SEASON', null, asOfDate);
    if (sPair && sPair.smallRate > 0) seasonalRate = sPair.smallRate;
  }
  if (monthlyRate == null) {
    const mPair = await commodityRateService.resolvePeriodPair(commodityId, 'JANUARY', null, asOfDate);
    if (mPair && mPair.smallRate > 0) monthlyRate = mPair.smallRate;
  }

  const applicableRate = effectiveRentType === 'Monthly'
    ? (monthlyRate ?? explicitBagPrice ?? storedFlat ?? null)
    : (seasonalRate ?? explicitBagPrice ?? storedFlat ?? null);
  if (typeof applicableRate !== 'number' || applicableRate <= 0) {
    throw new Error(HYBRID_RATE_REQUIRED_MESSAGE);
  }
  const flatRate =
    (explicitBagPrice && explicitBagPrice > 0 ? explicitBagPrice : null) ??
    (effectiveRentType === 'Monthly' ? (monthlyRate ?? seasonalRate) : (seasonalRate ?? monthlyRate));
  return { seasonalRate, monthlyRate, flatRate };
}

/**
 * Shared movement historical net-rent resolver for Merge, Sorting, and Ownership Transfer.
 * Computes expected storage rent and separates any included inward Hamali share.
 */
export async function computeMovementHistoricalNetRent(
  params: ComputeMovementHistoricalNetRentParams,
): Promise<number> {
  const { hamaliShare, ...deliveryRentParams } = params;
  const { expectedRentCharge, hamaliIncludedInExpectedRent } =
    await computeExpectedDeliveryRent(deliveryRentParams);
  return resolveInclusiveNetStorageRent(
    expectedRentCharge,
    hamaliShare,
    expectedRentCharge > 0 && hamaliIncludedInExpectedRent,
  );
}
