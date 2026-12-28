import type { ClientSession } from 'mongoose';
import {
  canCalculateAuthoritativeRent, hasCompletedStorage,
  hybridNetRate, resolveHybridAgreement, HYBRID_RATE_REQUIRED_MESSAGE, computeRepackedProspectiveRent, type ComputeRepackedProspectiveRentInput,
  resolveControllerRentType, resolveRunningStorageRates,
  isHybridBagCategory,
  resolveActiveGrnRateType,
  resolveInclusiveNetStorageRent,
  type RentType,
} from '@cold-storage/contracts';
import { CommodityRateModel } from '../../database/models/commodity-rate.model.js';
import {
  computeExpectedDeliveryRent,
  type ComputeDeliveryRentParams,
} from '../delivery/handlers/delivery-rent.helper.js';

export interface ComputeMovementHistoricalNetRentParams extends ComputeDeliveryRentParams {
  hamaliShare: number;
}

/** Advances completedRentThrough only when completed periods actually existed and settled. */
export function resolveSettledThroughDate(params: {
  effectiveRentType: RentType; inwardDate: Date | string; movementDate: Date;
  currentCompletedRentThrough?: Date | null; settled?: boolean;
}): Date | undefined {
  const { effectiveRentType, inwardDate, movementDate, currentCompletedRentThrough, settled = true } = params;
  if (!settled) return currentCompletedRentThrough ?? undefined;
  if (currentCompletedRentThrough && movementDate.toISOString().slice(0, 10) <= new Date(currentCompletedRentThrough).toISOString().slice(0, 10)) {
    return currentCompletedRentThrough;
  }
  return hasCompletedStorage({ effectiveRentType, inwardDate, movementDate, completedRentThrough: currentCompletedRentThrough })
    ? movementDate : (currentCompletedRentThrough ?? undefined);
}

export interface ResolvedHybridRatesResult {
  seasonalRate: number | null;
  monthlyRate: number | null;
  flatRate: number | null;
}

// Resolve the applicable manual rate before any movement can be persisted.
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
  const { grn, asOfDate } = params;
  const stored = resolveHybridAgreement(grn);
  const seasonalRate = params.explicitSeasonalBagPrice ?? params.explicitBagPrice ?? stored.seasonalRate;
  const monthlyRate = params.explicitMonthlyBagPrice ?? params.explicitBagPrice ?? stored.monthlyRate;
  const type = resolveActiveGrnRateType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate });
  const explicit = params.explicitBagPrice ?? (type === 'Monthly' ? params.explicitMonthlyBagPrice : params.explicitSeasonalBagPrice);
  const flatRate = (explicit && explicit > 0 ? explicit : null) ?? stored.flatRate ?? (type === 'Monthly' ? monthlyRate : seasonalRate);
  if (!flatRate || flatRate <= 0) throw new Error(HYBRID_RATE_REQUIRED_MESSAGE);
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
  if (isHybridBagCategory(params.bagType) || isHybridBagCategory(params.bagCategory)) return 0;
  const { expectedRentCharge, hamaliIncludedInExpectedRent } =
    await computeExpectedDeliveryRent(deliveryRentParams);
  return resolveInclusiveNetStorageRent(
    expectedRentCharge,
    hamaliShare,
    expectedRentCharge > 0 && hamaliIncludedInExpectedRent,
  );
}

/** Price the single active subscription without changing intake rates or creating a receivable. */
export async function resolveActiveStorageRent(
  grn: { commodityId: string; bagType?: string; date: Date; hamaliRate?: number | null; isCompositionVerified?: boolean | null },
  asOfDate: Date,
  input: ComputeRepackedProspectiveRentInput & { isCompositionVerified?: boolean | null },
  session?: ClientSession,
): Promise<number | null> {
  if (input.newTotalBags <= 0) return 0;
  const rentType = resolveActiveGrnRateType({ rentType: input.rentType, inwardDate: grn.date, asOfDate });
  const active = { ...input, rentType, storageOnly: true };
  const doc = await CommodityRateModel.findOne({
    commodityId: grn.commodityId, rentType: resolveControllerRentType(rentType), isActive: true,
  }, null, { session }).lean().exec();
  if (isHybridBagCategory(input.resultingBagType)) {
    const agreement = resolveHybridAgreement({ ...input, date: grn.date, bagType: grn.bagType }, {
      seasonalBagPrice: input.repackSeasonalBagPrice, monthlyBagPrice: input.repackMonthlyBagPrice,
      bagPrice: input.repackSeasonalBagPrice == null && input.repackMonthlyBagPrice == null ? input.repackBagPrice : null,
    });
    const agreed = (rentType === 'Monthly' ? agreement.monthlyRate : agreement.seasonalRate) ?? agreement.flatRate;
    if (!agreed || agreed <= 0) throw new Error(HYBRID_RATE_REQUIRED_MESSAGE);
    const net = hybridNetRate(agreed, grn.hamaliRate ?? input.hamaliRate ?? 0);
    return computeRepackedProspectiveRent({ ...active, repackBagPrice: net, repackMonthlyBagPrice: null, repackSeasonalBagPrice: null, hamaliRate: 0 });
  }
  const rates = resolveRunningStorageRates({
    ...input, date: grn.date, hamaliRate: grn.hamaliRate ?? input.hamaliRate, activeHamaliRate: input.hamaliRate,
  }, asOfDate, doc);
  const sRate = rates?.small ?? input.smallBagPrice ?? null;
  const bRate = rates?.big ?? input.bigBagPrice ?? null;
  if (!canCalculateAuthoritativeRent({
    bagType: input.resultingBagType, bags: input.newTotalBags, smallBags: input.newSmallBags, bigBags: input.newBigBags,
    isCompositionVerified: input.isCompositionVerified ?? grn.isCompositionVerified, bagPrice: input.bagPrice ?? null,
    smallBagPrice: sRate, bigBagPrice: bRate,
  }).canCalculate) {
    return null;
  }
  if (rates) return computeRepackedProspectiveRent({ ...active, bagPrice: null,
    smallBagPrice: rates.small, bigBagPrice: rates.big, hamaliRate: 0 });
  if ((grn.bagType === 'S' && !input.newBigBags && input.smallBagPrice != null)
    || (grn.bagType === 'B' && !input.newSmallBags && input.bigBagPrice != null)) {
    return computeRepackedProspectiveRent(active);
  }
  throw new Error('Missing historical storage rates for ' + rentType);
}
