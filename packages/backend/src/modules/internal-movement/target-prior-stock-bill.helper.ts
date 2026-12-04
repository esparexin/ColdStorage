import type mongoose from 'mongoose';
import {
  computeRepackPriorStockBill,
  computeRepackedProspectiveRent,
  isHybridBagCategory,
  resolveEffectiveGrnRentType,
  seasonYearForInwardDate,
  toExcludedPeriodKeys,
  type BagType,
  type RepackGrnInput,
  type RepackPriorStockBillSummary,
  type RentType,
} from '@cold-storage/contracts';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { commodityRateService } from '../commodities/commodity-rate.service.js';
import { rentExtensionRepository } from '../rent/rent-extension.repository.js';
import { insertInternalMovementChallanBill } from './movement-challan.helper.js';

export type TargetOldBagsBillSummary = RepackPriorStockBillSummary;

export interface PriorStockBillGrnLike {
  id: string;
  grnNumber: string;
  customerId?: string | null;
  customerName?: string | null;
  commodityId: string;
  commodityName?: string | null;
  chamber?: string | null;
  marks?: string | null;
  date: Date | string;
  rentAmount?: number | null;
  hamaliAmount?: number | null;
  bagPrice?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
}

/**
 * Resolves Commodity/GRN rates and already-finalized RentExtensions, then delegates
 * Bill 1 (`del-rpk-old-`) computation to contracts `computeRepackPriorStockBill`.
 */
export async function resolveTargetOldBagsBill(params: {
  facilityId: string;
  targetGrn: PriorStockBillGrnLike;
  input?: {
    targetBagPrice?: number | null;
    targetSeasonalBagPrice?: number | null;
    targetMonthlyBagPrice?: number | null;
  };
  effectiveTargetRentType: RentType;
  effectiveBagType: BagType;
  isTargetHybrid: boolean;
  confirmedTotalBags: number;
  snapshotSmallBags: number;
  snapshotBigBags: number;
  effectiveTargetHamaliRate: number;
  moveDate: Date;
  alreadyBilledAmount?: number | null;
  extraExcludePeriodKeys?: string[];
  session: mongoose.ClientSession;
}): Promise<TargetOldBagsBillSummary | null> {
  const {
    facilityId, targetGrn, input, effectiveTargetRentType, effectiveBagType,
    isTargetHybrid, confirmedTotalBags, snapshotSmallBags, snapshotBigBags,
    effectiveTargetHamaliRate, moveDate, alreadyBilledAmount, extraExcludePeriodKeys = [], session,
  } = params;
  if (confirmedTotalBags <= 0) return null;

  const hybridSeasonal = input?.targetSeasonalBagPrice ?? input?.targetBagPrice ?? targetGrn.bagPrice ?? targetGrn.smallBagPrice;
  const seasonalPair = isTargetHybrid && typeof hybridSeasonal === 'number'
    ? { smallRate: hybridSeasonal, bigRate: hybridSeasonal }
    : targetGrn.smallBagPrice != null || targetGrn.bigBagPrice != null
      ? { smallRate: targetGrn.smallBagPrice ?? targetGrn.bigBagPrice ?? 0, bigRate: targetGrn.bigBagPrice ?? targetGrn.smallBagPrice ?? 0 }
      : (await commodityRateService.resolvePeriodPair(targetGrn.commodityId, 'SEASON', targetGrn.bagPrice ?? null)) ?? { smallRate: 0, bigRate: 0 };

  const hybridMonthly = input?.targetMonthlyBagPrice ?? input?.targetBagPrice ?? targetGrn.bagPrice;
  const monthlyPair = isTargetHybrid && typeof hybridMonthly === 'number'
    ? { smallRate: hybridMonthly, bigRate: hybridMonthly }
    : (await commodityRateService.resolvePeriodPair(targetGrn.commodityId, 'JANUARY', targetGrn.bagPrice ?? null)) ?? { smallRate: 0, bigRate: 0 };

  const allExts = effectiveTargetRentType === 'Monthly'
    ? []
    : await rentExtensionRepository.findExtensionsByGrn(facilityId, targetGrn.id, session);
  const excludePeriodKeys = Array.from(new Set([...toExcludedPeriodKeys(allExts), ...extraExcludePeriodKeys]));

  return computeRepackPriorStockBill({
    inwardDate: targetGrn.date,
    movementDate: moveDate,
    effectiveRentType: effectiveTargetRentType,
    bagType: effectiveBagType,
    oldTotalBags: confirmedTotalBags,
    oldSmallBags: snapshotSmallBags,
    oldBigBags: snapshotBigBags,
    isHybrid: isTargetHybrid,
    seasonalRates: { small: seasonalPair.smallRate, big: seasonalPair.bigRate },
    monthlyRates: { small: monthlyPair.smallRate, big: monthlyPair.bigRate },
    bagPrice: targetGrn.bagPrice,
    smallBagPrice: targetGrn.smallBagPrice,
    bigBagPrice: targetGrn.bigBagPrice,
    hamaliRate: effectiveTargetHamaliRate,
    hamaliAlreadyZero: targetGrn.hamaliAmount === 0,
    excludePeriodKeys,
    storedRentAmount: targetGrn.rentAmount,
    alreadyBilledAmount,
  });
}

/** Resolves CommodityRate fallback pair when a non-hybrid GRN lacks persisted per-bag prices. */
export async function resolveRepackFallbackRates(params: {
  commodityId: string;
  effectiveRentType: RentType;
  isHybrid: boolean;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  bagPrice?: number | null;
}): Promise<{ smallRate: number; bigRate: number } | null> {
  if (params.isHybrid || params.smallBagPrice != null || params.bigBagPrice != null || params.bagPrice != null) {
    return null;
  }
  return commodityRateService.resolvePeriodPair(
    params.commodityId,
    params.effectiveRentType === 'Monthly' ? 'JANUARY' : 'SEASON',
    null,
  );
}

/** Issues an unpaid Old-Bags Rent Bill (`del-rpk-old-`) prior to Repack (Merge, Sorting, or Ownership Transfer). */
export async function createTargetOldBagsBill(params: {
  facilityId: string;
  targetGrn: PriorStockBillGrnLike;
  billedCustomer?: { id: string; name: string } | null;
  moveDate: Date;
  oldBagsBill?: TargetOldBagsBillSummary | null;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ deliveryId: string; challanNumber: string } | null> {
  const { facilityId, targetGrn, billedCustomer, moveDate, oldBagsBill, userId, session } = params;
  if (!oldBagsBill || oldBagsBill.amount <= 0) return null;
  const totalBags = oldBagsBill.smallBags + oldBagsBill.bigBags;
  if (totalBags <= 0) return null;

  return insertInternalMovementChallanBill({
    idPrefix: 'del-rpk-old',
    facilityId,
    grnId: targetGrn.id,
    grnNumber: targetGrn.grnNumber,
    customerId: billedCustomer?.id ?? targetGrn.customerId ?? '',
    customerName: billedCustomer?.name ?? targetGrn.customerName ?? 'N/A',
    commodityId: targetGrn.commodityId,
    commodityName: targetGrn.commodityName || 'Commodity',
    chamber: targetGrn.chamber || 'N/A',
    bagType: oldBagsBill.bagType,
    smallBags: oldBagsBill.smallBags,
    bigBags: oldBagsBill.bigBags,
    marks: targetGrn.marks || null,
    rentCharge: oldBagsBill.amount,
    remarks: `Old-Bags Rent Settlement prior to Repack (${totalBags} bags)`,
    date: moveDate,
    userId,
    session,
  });
}

/** Shared Two-Bill updater for Sorting Step 2 (`repack-grn`): issues `del-rpk-old-`, zeroes inward hamali, and recalculates new repacked rent. */
export async function applySortRepackTwoBillUpdates(params: {
  facilityId: string; grn: GrnDoc; prevStock: { total: number; smallBags: number; bigBags: number };
  originalBagType: BagType; originalIntakeBags: number; resultingBagType: 'S/B' | 'Hybrid';
  isHybrid: boolean; inSmall: number; inBig: number; actualRepackedBags: number;
  effectiveIntakeHamaliRate: number; movementDate: Date; input: RepackGrnInput;
  userId: string; session: mongoose.ClientSession;
}): Promise<{ oldBagsDeliveryId?: string; oldBagsChallanNumber?: string; oldBagsBillAmount?: number }> {
  const {
    facilityId, grn, prevStock, originalBagType, originalIntakeBags, resultingBagType,
    isHybrid, inSmall, inBig, actualRepackedBags, effectiveIntakeHamaliRate,
    movementDate, input, userId, session,
  } = params;
  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate,
  });
  const isOldHybrid = originalBagType === 'Hybrid' || isHybridBagCategory(originalBagType);
  const originSeason = seasonYearForInwardDate(grn.date);
  const currentSeason = seasonYearForInwardDate(movementDate);
  const extraExcludePeriodKeys = originSeason < currentSeason ? [`SEASON_${originSeason}`] : [];

  const oldBagsBill = await resolveTargetOldBagsBill({
    facilityId, targetGrn: grn, effectiveTargetRentType: effectiveRentType, effectiveBagType: originalBagType,
    isTargetHybrid: isOldHybrid, confirmedTotalBags: prevStock.total,
    snapshotSmallBags: isOldHybrid ? prevStock.total : prevStock.smallBags,
    snapshotBigBags: isOldHybrid ? 0 : prevStock.bigBags,
    effectiveTargetHamaliRate: effectiveIntakeHamaliRate, moveDate: movementDate,
    extraExcludePeriodKeys, session,
  });
  const oldBagsCreated = oldBagsBill
    ? await createTargetOldBagsBill({ facilityId, targetGrn: grn, moveDate: movementDate, oldBagsBill, userId, session })
    : null;

  const fallbackRates = await resolveRepackFallbackRates({
    commodityId: grn.commodityId, effectiveRentType, isHybrid,
    smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice,
  });

  grn.bagType = resultingBagType;
  if (isHybrid) {
    const sPrice = input.repackSeasonalBagPrice ?? input.repackBagPrice;
    const mPrice = input.repackMonthlyBagPrice ?? input.repackBagPrice;
    const flat = input.repackBagPrice ?? sPrice ?? mPrice;
    if (typeof flat === 'number' && flat > 0) grn.bagPrice = flat;
    if (typeof sPrice === 'number' && sPrice > 0) grn.smallBagPrice = sPrice;
    if (typeof mPrice === 'number' && mPrice > 0) grn.bigBagPrice = mPrice;
  }
  if (oldBagsCreated) grn.hamaliAmount = 0;
  if (!isHybrid && fallbackRates) {
    if (grn.smallBagPrice == null && fallbackRates.smallRate > 0) grn.smallBagPrice = fallbackRates.smallRate;
    if (grn.bigBagPrice == null && fallbackRates.bigRate > 0) grn.bigBagPrice = fallbackRates.bigRate;
  }
  const rateBasisBags = originalIntakeBags > 0 ? originalIntakeBags : prevStock.total;
  grn.rentAmount = computeRepackedProspectiveRent({
    rentType: effectiveRentType, resultingBagType, newTotalBags: actualRepackedBags,
    newSmallBags: isHybrid ? 0 : inSmall, newBigBags: isHybrid ? 0 : inBig,
    previousRentAmount: grn.rentAmount, previousBagsForDerive: rateBasisBags,
    bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
    fallbackRates, repackBagPrice: input.repackBagPrice,
    repackSeasonalBagPrice: input.repackSeasonalBagPrice, repackMonthlyBagPrice: input.repackMonthlyBagPrice,
  });

  return {
    oldBagsDeliveryId: oldBagsCreated?.deliveryId,
    oldBagsChallanNumber: oldBagsCreated?.challanNumber,
    oldBagsBillAmount: oldBagsBill?.amount,
  };
}
