import type mongoose from 'mongoose';
import {
  computeRepackPriorStockBill,
  computeRepackedProspectiveRent,
  isHybridBagCategory,
  resolveEffectiveGrnRentType,
  seasonYearForInwardDate,
  toExcludedPeriodKeys,
  type BagType,
  type RepackBillingDecision,
  type RepackGrnInput,
  type RepackPriorStockBillSummary,
  type RentType,
} from '@cold-storage/contracts';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { commodityRateService } from '../commodities/commodity-rate.service.js';
import { resolvePriorLifecycleBillingState } from '../common/hamali-resolution.js';
import type { ResolvedHybridRatesResult } from './movement-historical-rent.helper.js';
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
  activeMovementId?: string | null;
  activeHamaliRate?: number | null;
  bagPrice?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
}

/**
 * Resolves Commodity/GRN rates and already-finalized RentExtensions, then delegates
 * Bill 1 (`del-rpk-old-`) computation to contracts `computeRepackPriorStockBill`.
 */
export async function resolveTargetOldBagsBill(params: {
  facilityId: string; targetGrn: PriorStockBillGrnLike;
  input?: { targetBagPrice?: number | null; targetSeasonalBagPrice?: number | null; targetMonthlyBagPrice?: number | null };
  effectiveTargetRentType: RentType; effectiveBagType: BagType; isTargetHybrid: boolean;
  confirmedTotalBags: number; snapshotSmallBags: number; snapshotBigBags: number;
  effectiveTargetHamaliRate: number; moveDate: Date; alreadyBilledAmount?: number | null;
  extraExcludePeriodKeys?: string[]; session: mongoose.ClientSession;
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

  const [allExts, priorState] = await Promise.all([
    effectiveTargetRentType === 'Monthly'
      ? Promise.resolve([])
      : rentExtensionRepository.findExtensionsByGrn(facilityId, targetGrn.id, session),
    resolvePriorLifecycleBillingState({
      facilityId, grnId: targetGrn.id, activeMovementId: targetGrn.activeMovementId ?? null,
      movementDate: moveDate, isMonthly: effectiveTargetRentType === 'Monthly', session,
    }),
  ]);
  const excludePeriodKeys = Array.from(new Set([...toExcludedPeriodKeys(allExts), ...extraExcludePeriodKeys]));
  const priorAgreedHamaliRate = targetGrn.activeMovementId && targetGrn.activeHamaliRate != null
    ? targetGrn.activeHamaliRate
    : effectiveTargetHamaliRate;

  return computeRepackPriorStockBill({
    inwardDate: targetGrn.date, movementDate: moveDate, effectiveRentType: effectiveTargetRentType, bagType: effectiveBagType,
    oldTotalBags: confirmedTotalBags, oldSmallBags: snapshotSmallBags, oldBigBags: snapshotBigBags, isHybrid: isTargetHybrid,
    seasonalRates: { small: seasonalPair.smallRate, big: seasonalPair.bigRate },
    monthlyRates: { small: monthlyPair.smallRate, big: monthlyPair.bigRate },
    bagPrice: targetGrn.bagPrice, smallBagPrice: targetGrn.smallBagPrice, bigBagPrice: targetGrn.bigBagPrice,
    hamaliRate: priorAgreedHamaliRate, hamaliAlreadyZero: targetGrn.hamaliAmount === 0 || priorState.priorHamaliAlreadyBilled,
    excludePeriodKeys, storedRentAmount: targetGrn.rentAmount, alreadyBilledAmount, alreadyBilledHamali: priorState.alreadyBilledHamali,
  });
}

/** Resolves Prior-Stock bill summary, returning ₹0 · Settled when no prior PRIOR_STOCK bill exists and net due is ₹0. */
export async function resolveOrZeroOldBagsBill(
  params: Parameters<typeof resolveTargetOldBagsBill>[0] & { hasExistingPriorBill?: boolean },
): Promise<TargetOldBagsBillSummary | null> {
  const bill = await resolveTargetOldBagsBill(params);
  if (bill) return bill;
  if (params.confirmedTotalBags <= 0) return null;
  const hasPrior = params.hasExistingPriorBill ?? Boolean(await DeliveryChallanModel.exists({ facilityId: params.facilityId, grnId: params.targetGrn.id, status: 'ISSUED', billScope: 'PRIOR_STOCK' }).session(params.session));
  if (hasPrior) return null;
  return {
    amount: 0, netRentAmount: 0, hamaliAmount: 0, hamaliBags: 0, hamaliRate: 0,
    smallBags: params.snapshotSmallBags, bigBags: params.snapshotBigBags, bagType: params.effectiveBagType,
  };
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

/** Issues an unpaid Prior-Stock Settlement Rent Bill prior to Repack (Merge, Sorting, or Ownership Transfer). */
export async function createTargetOldBagsBill(params: {
  facilityId: string;
  targetGrn: PriorStockBillGrnLike;
  mergeSettlement?: boolean;
  billedCustomer?: { id: string; name: string } | null;
  moveDate: Date;
  movementId?: string | null;
  oldBagsBill?: TargetOldBagsBillSummary | null;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ deliveryId: string; challanNumber: string } | null> {
  const { facilityId, targetGrn, billedCustomer, moveDate, movementId, oldBagsBill, userId, session } = params;
  if (!oldBagsBill || oldBagsBill.amount < 0) return null;
  const totalBags = oldBagsBill.smallBags + oldBagsBill.bigBags;
  if (totalBags <= 0) return null;

  return insertInternalMovementChallanBill({
    idPrefix: params.mergeSettlement ? 'del-mrg' : 'del-rpk-old',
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
    remarks: params.mergeSettlement ? `Merge Target Rent Bill (${totalBags} bags)` : `Old-Bags Rent Settlement prior to Repack (${totalBags} bags)`,
    date: moveDate,
    userId,
    session,
    movementId: movementId ?? null,
    billScope: 'PRIOR_STOCK',
    billedHamaliRate: oldBagsBill.hamaliRate,
    billedHamaliBags: oldBagsBill.hamaliBags,
    billedNetRentAmount: oldBagsBill.netRentAmount,
    billedHamaliAmount: oldBagsBill.hamaliAmount,
  });
}

/** Shared Two-Bill updater for Sorting Step 2 (`repack-grn`): settles prior unbilled obligations and continues current subscription. */
export async function applySortRepackTwoBillUpdates(params: {
  facilityId: string; grn: GrnDoc; prevStock: { total: number; smallBags: number; bigBags: number };
  originalBagType: BagType; originalIntakeBags: number; resultingBagType: 'S/B' | 'Hybrid';
  isHybrid: boolean; inSmall: number; inBig: number; actualRepackedBags: number;
  effectiveIntakeHamaliRate: number; newRepackHamaliRate: number; hamaliGenerationMode: RepackBillingDecision;
  resolvedHybridRates?: ResolvedHybridRatesResult;
  movementId: string; movementDate: Date; input: RepackGrnInput; userId: string; session: mongoose.ClientSession;
}): Promise<{ oldBagsDeliveryId?: string; oldBagsChallanNumber?: string; oldBagsBillAmount?: number }> {
  const {
    facilityId, grn, prevStock, originalBagType, originalIntakeBags, resultingBagType,
    isHybrid, inSmall, inBig, actualRepackedBags, effectiveIntakeHamaliRate,
    newRepackHamaliRate, hamaliGenerationMode, resolvedHybridRates, movementId, movementDate, input, userId, session,
  } = params;
  const effectiveRentType = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate });
  const isOldHybrid = originalBagType === 'Hybrid' || isHybridBagCategory(originalBagType);
  const currentSeason = seasonYearForInwardDate(movementDate);
  const extraExcludePeriodKeys = seasonYearForInwardDate(grn.date) < currentSeason ? [`SEASON_${seasonYearForInwardDate(grn.date)}`] : [];
  const priorState = await resolvePriorLifecycleBillingState({
    facilityId, grnId: grn.id, activeMovementId: grn.activeMovementId ?? null,
    movementDate, isMonthly: effectiveRentType === 'Monthly', session,
  });

  const oldBagsBill = await resolveOrZeroOldBagsBill({
    facilityId, targetGrn: grn, effectiveTargetRentType: effectiveRentType, effectiveBagType: originalBagType,
    isTargetHybrid: isOldHybrid, confirmedTotalBags: prevStock.total,
    snapshotSmallBags: isOldHybrid ? prevStock.total : prevStock.smallBags,
    snapshotBigBags: isOldHybrid ? 0 : prevStock.bigBags,
    effectiveTargetHamaliRate: effectiveIntakeHamaliRate, moveDate: movementDate, extraExcludePeriodKeys, session,
  });
  const oldBagsCreated = oldBagsBill
    ? await createTargetOldBagsBill({ facilityId, targetGrn: grn, moveDate: movementDate, movementId, oldBagsBill, userId, session })
    : null;

  const fallbackRates = await resolveRepackFallbackRates({
    commodityId: grn.commodityId, effectiveRentType, isHybrid,
    smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice,
  });

  grn.bagType = resultingBagType;
  if (isHybrid) {
    grn.bagPrice = resolvedHybridRates?.flatRate ?? grn.bagPrice ?? null;
    grn.smallBagPrice = resolvedHybridRates?.seasonalRate ?? null;
    grn.bigBagPrice = resolvedHybridRates?.monthlyRate ?? null;
  }
  if (!isHybrid && fallbackRates) {
    if (grn.smallBagPrice == null && fallbackRates.smallRate > 0) grn.smallBagPrice = fallbackRates.smallRate;
    if (grn.bigBagPrice == null && fallbackRates.bigRate > 0) grn.bigBagPrice = fallbackRates.bigRate;
  }
  grn.hamaliAmount = 0;
  grn.activeMovementId = movementId;
  grn.activeHamaliRate = newRepackHamaliRate;

  const rateBasisBags = originalIntakeBags > 0 ? originalIntakeBags : prevStock.total;
  grn.rentAmount = computeRepackedProspectiveRent({
    rentType: effectiveRentType, resultingBagType, newTotalBags: actualRepackedBags,
    newSmallBags: isHybrid ? 0 : inSmall, newBigBags: isHybrid ? 0 : inBig,
    previousRentAmount: grn.rentAmount, previousBagsForDerive: rateBasisBags,
    bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
    fallbackRates, repackBagPrice: input.repackBagPrice,
    repackSeasonalBagPrice: input.repackSeasonalBagPrice, repackMonthlyBagPrice: input.repackMonthlyBagPrice,
    hamaliRate: newRepackHamaliRate, hamaliGenerationMode, priorActiveDeliveredRent: priorState.priorActiveDeliveredRent,
  });

  return { oldBagsDeliveryId: oldBagsCreated?.deliveryId, oldBagsChallanNumber: oldBagsCreated?.challanNumber, oldBagsBillAmount: oldBagsBill?.amount };
}
