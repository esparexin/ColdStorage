import type mongoose from 'mongoose';
import {
  resolveCommodityRateAtDate, subscriptionRateGap, resolvePriorStockHybridAgreement, type HybridRenewal, computeRepackPriorStockBill, resolveControllerRentType,
  isHybridBagCategory, resolveEffectiveGrnRentType, resolveHybridPeriodRatesByKey, resolveRepackedLockedPeriodKeys, toExcludedPeriodKeys, validateYearlyHybridRates,
  type BagType, type RepackBillingDecision, type RepackGrnInput, type RepackPriorStockBillSummary,
  type PeriodRatesByKey, type RentType, type YearlyHybridRates,
} from '@cold-storage/contracts';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { commodityRateService } from '../commodities/commodity-rate.service.js';
import { CommodityRateModel } from '../../database/models/commodity-rate.model.js';
import { resolveSettledThroughDate, type ResolvedHybridRatesResult } from './movement-historical-rent.helper.js';
import { rentExtensionRepository } from '../rent/rent-extension.repository.js';
import { insertInternalMovementChallanBill } from './movement-challan.helper.js';

export type TargetOldBagsBillSummary = RepackPriorStockBillSummary & {
  yearlyHybridRates?: YearlyHybridRates; periodRatesByKey?: PeriodRatesByKey;
};

export interface PriorStockBillGrnLike {
  bagType?: string; rentType?: RentType;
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
  hamaliRate?: number | null;
  hybridRenewals?: HybridRenewal[];
  completedRentThrough?: Date | null;
  sortedAt?: Date | string | null;
  isSorted?: boolean | null;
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
  input?: { targetBagPrice?: number | null; targetSeasonalBagPrice?: number | null; targetMonthlyBagPrice?: number | null; yearlyHybridRates?: YearlyHybridRates };
  effectiveTargetRentType: RentType; effectiveBagType: BagType; isTargetHybrid: boolean;
  confirmedTotalBags: number; snapshotSmallBags: number; snapshotBigBags: number;
  effectiveTargetHamaliRate: number; moveDate: Date; alreadyBilledAmount?: number | null;
  mergingSource?: boolean; storageOnly?: boolean; extraExcludePeriodKeys?: string[]; session: mongoose.ClientSession;
}): Promise<TargetOldBagsBillSummary | null> {
  const {
    facilityId, targetGrn, input, effectiveTargetRentType, effectiveBagType,
    isTargetHybrid, confirmedTotalBags, snapshotSmallBags, snapshotBigBags,
    effectiveTargetHamaliRate, moveDate, alreadyBilledAmount, extraExcludePeriodKeys = [], session,
  } = params;
  if (confirmedTotalBags <= 0) return null;
  if (targetGrn.completedRentThrough && moveDate.toISOString().slice(0, 10) < targetGrn.completedRentThrough.toISOString().slice(0, 10)) {
    throw new Error('Movement date cannot precede the last rent settlement');
  }

  const { seasonalRate: hybridSeasonal, monthlyRate: hybridMonthly, flatRate: hybridFlat } = resolvePriorStockHybridAgreement(
    { date: targetGrn.date, bagType: targetGrn.bagType, rentType: targetGrn.rentType ?? effectiveTargetRentType,
      bagPrice: targetGrn.bagPrice, smallBagPrice: targetGrn.smallBagPrice, bigBagPrice: targetGrn.bigBagPrice },
    { bagPrice: input?.targetBagPrice, seasonalBagPrice: input?.targetSeasonalBagPrice, monthlyBagPrice: input?.targetMonthlyBagPrice },
    isTargetHybrid,
  );
  const seasonalPair = isTargetHybrid
    ? { smallRate: hybridSeasonal ?? hybridFlat ?? 0, bigRate: hybridSeasonal ?? hybridFlat ?? 0 }
    : targetGrn.smallBagPrice != null || targetGrn.bigBagPrice != null
      ? { smallRate: targetGrn.smallBagPrice ?? targetGrn.bigBagPrice ?? 0, bigRate: targetGrn.bigBagPrice ?? targetGrn.smallBagPrice ?? 0 }
      : (await commodityRateService.resolvePeriodPair(targetGrn.commodityId, 'SEASON', targetGrn.bagPrice ?? null, new Date(targetGrn.date))) ?? { smallRate: 0, bigRate: 0 };

  const monthlyPair = isTargetHybrid
    ? { smallRate: hybridMonthly ?? hybridFlat ?? 0, bigRate: hybridMonthly ?? hybridFlat ?? 0 }
    : (await commodityRateService.resolvePeriodPair(targetGrn.commodityId, 'JANUARY', targetGrn.bagPrice ?? null, new Date(targetGrn.date))) ?? { smallRate: 0, bigRate: 0 };

  const allExts = effectiveTargetRentType === 'Monthly' ? []
    : await rentExtensionRepository.findExtensionsByGrn(facilityId, targetGrn.id, session);
  const rates = await CommodityRateModel.find({
    commodityId: targetGrn.commodityId, isActive: true,
  }, null, { session }).lean().exec();
  const excludePeriodKeys = Array.from(new Set([...toExcludedPeriodKeys(allExts), ...extraExcludePeriodKeys]));
  const priorAgreedHamaliRate = targetGrn.activeMovementId && targetGrn.activeHamaliRate != null
    ? targetGrn.activeHamaliRate
    : effectiveTargetHamaliRate;

  let through = targetGrn.completedRentThrough;
  if (params.storageOnly && !through) {
    // Legacy settlements must not be billed again at the first transition.
    const prior = await DeliveryChallanModel.find({
      facilityId, grnId: targetGrn.id, status: 'ISSUED', rentCharge: { $gt: 0 },
      id: /^del-(srt|mrg|trf|rpk-old)-/,
    }, { date: 1 }, { session }).sort({ date: -1 }).limit(1).lean().exec();
    if (prior[0]) {
      if (prior[0].date > moveDate) throw new Error('Movement predates prior settlement');
      through = prior[0].date;
    }
  }
  const seasonalRateDoc = rates.find(r => r.rentType === 'Seasonal'), monthlyRateDoc = rates.find(r => r.rentType === 'Monthly');
  const gap = !isTargetHybrid && subscriptionRateGap({ bagType: targetGrn.bagType, date: targetGrn.date, completedRentThrough: through, rentType: targetGrn.rentType ?? effectiveTargetRentType,
    bagPrice: targetGrn.bagPrice, smallBagPrice: targetGrn.smallBagPrice, bigBagPrice: targetGrn.bigBagPrice }, moveDate, { seasonal: seasonalRateDoc, monthly: monthlyRateDoc }, excludePeriodKeys);
  if (gap) throw new Error(gap);
  const lockedPeriodKeys = isTargetHybrid ? resolveRepackedLockedPeriodKeys({ ...targetGrn, rentType: effectiveTargetRentType }) : [];
  const yrKeys = isTargetHybrid && input?.yearlyHybridRates && Object.keys(input.yearlyHybridRates).length > 0 ? input.yearlyHybridRates : undefined;
  if (yrKeys) {
    const baseS = hybridSeasonal ?? hybridFlat ?? undefined, baseM = hybridMonthly ?? hybridFlat ?? undefined;
    const yrErr = validateYearlyHybridRates({ rentType: effectiveTargetRentType, inwardDate: targetGrn.date, operationalDate: moveDate, completedRentThrough: through, excludePeriodKeys, lockedPeriodKeys, completedOnly: Boolean(params.storageOnly), baseSeasonalRate: baseS, baseMonthlyRate: baseM, hamaliRate: priorAgreedHamaliRate, yearlyHybridRates: yrKeys });
    if (yrErr) throw new Error(`Hybrid rate invalid: ${yrErr}`);
  }
  const bill = computeRepackPriorStockBill({
    hybridMovement: params.mergingSource ? 'mergeSource' : 'continuing', storageOnly: params.storageOnly,
    hybridRenewals: targetGrn.hybridRenewals, completedRentThrough: through, inwardDate: targetGrn.date, movementDate: moveDate,
    effectiveRentType: effectiveTargetRentType, bagType: effectiveBagType, oldTotalBags: confirmedTotalBags,
    oldSmallBags: snapshotSmallBags, oldBigBags: snapshotBigBags, isHybrid: isTargetHybrid,
    seasonalRates: { small: seasonalPair.smallRate, big: seasonalPair.bigRate }, monthlyRates: { small: monthlyPair.smallRate, big: monthlyPair.bigRate },
    bagPrice: isTargetHybrid ? hybridFlat : targetGrn.bagPrice, smallBagPrice: targetGrn.smallBagPrice, bigBagPrice: targetGrn.bigBagPrice,
    hamaliRate: priorAgreedHamaliRate, intakeHamaliRate: targetGrn.hamaliRate, excludePeriodKeys, lockedPeriodKeys,
    storedRentAmount: targetGrn.rentAmount, alreadyBilledAmount, seasonalRateDoc, monthlyRateDoc, yearlyHybridRates: yrKeys,
  });
  if (!bill || !yrKeys) return bill;
  const periodRatesByKey = effectiveTargetRentType === 'Seasonal' ? resolveHybridPeriodRatesByKey({
    inwardDate: targetGrn.date, operationalDate: moveDate, completedRentThrough: through, excludePeriodKeys, lockedPeriodKeys, completedOnly: Boolean(params.storageOnly),
    baseSeasonalRate: hybridSeasonal ?? hybridFlat ?? undefined, baseMonthlyRate: hybridMonthly ?? hybridFlat ?? undefined,
    hamaliRate: priorAgreedHamaliRate, hamaliAlreadySettled: Boolean(params.storageOnly), yearlyHybridRates: yrKeys,
  }) : undefined;
  return { ...bill, yearlyHybridRates: yrKeys, ...(periodRatesByKey ? { periodRatesByKey } : {}) };
}

/** Resolves CommodityRate fallback pair when a non-hybrid GRN lacks persisted per-bag prices. */
export async function resolveRepackFallbackRates(params: {
  date: Date | string; commodityId: string; effectiveRentType: RentType; session: mongoose.ClientSession;
  isHybrid: boolean;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  bagPrice?: number | null;
}): Promise<{ smallRate: number; bigRate: number } | null> {
  if (params.isHybrid || params.smallBagPrice != null || params.bigBagPrice != null || params.bagPrice != null) {
    return null;
  }
  // A versioned controller price must never become a fixed GRN agreement.
  const doc = await CommodityRateModel.findOne({
    commodityId: params.commodityId, rentType: resolveControllerRentType(params.effectiveRentType), isActive: true,
  }, null, { session: params.session }).lean().exec();
  return doc && !doc.rateHistory?.length && doc.hamaliSnapshot == null && resolveCommodityRateAtDate(doc, params.date)
    ? { smallRate: doc.smallRate, bigRate: doc.bigRate } : null;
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
  if (!oldBagsBill || oldBagsBill.amount <= 0) return null;
  const totalBags = oldBagsBill.smallBags + oldBagsBill.bigBags;
  if (totalBags <= 0) return null;

  return insertInternalMovementChallanBill({
    idPrefix: params.mergeSettlement ? 'del-mrg' : 'del-rpk-old',
    facilityId, grnId: targetGrn.id, grnNumber: targetGrn.grnNumber,
    customerId: billedCustomer?.id ?? targetGrn.customerId ?? '',
    customerName: billedCustomer?.name ?? targetGrn.customerName ?? 'N/A',
    commodityId: targetGrn.commodityId, commodityName: targetGrn.commodityName || 'Commodity',
    chamber: targetGrn.chamber || 'N/A', bagType: oldBagsBill.bagType,
    smallBags: oldBagsBill.smallBags, bigBags: oldBagsBill.bigBags,
    marks: targetGrn.marks || undefined, rentCharge: oldBagsBill.amount,
    remarks: params.mergeSettlement ? `Merge Target Rent Bill (${totalBags} bags)` : `Old-Bags Rent Settlement prior to Repack (${totalBags} bags)`,
    date: moveDate, userId, session, movementId: movementId ?? undefined, billScope: 'PRIOR_STOCK',
    billedHamaliRate: oldBagsBill.hamaliRate, billedHamaliBags: oldBagsBill.hamaliBags,
    billedNetRentAmount: oldBagsBill.netRentAmount, billedHamaliAmount: oldBagsBill.hamaliAmount,
    ...(oldBagsBill.yearlyHybridRates ? { yearlyHybridRates: oldBagsBill.yearlyHybridRates } : {}),
    ...(oldBagsBill.periodRatesByKey ? { periodRatesByKey: oldBagsBill.periodRatesByKey } : {}),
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
    facilityId, grn, prevStock, originalBagType, resultingBagType,
    isHybrid, effectiveIntakeHamaliRate,
    newRepackHamaliRate, resolvedHybridRates, movementId, movementDate, userId, session,
  } = params;
  const effectiveRentType = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate });
  const isOldHybrid = originalBagType === 'Hybrid' || isHybridBagCategory(originalBagType);
  const oldBagsBill = await resolveTargetOldBagsBill({
    facilityId, targetGrn: grn.toObject(), effectiveTargetRentType: effectiveRentType, effectiveBagType: originalBagType,
    isTargetHybrid: isOldHybrid, confirmedTotalBags: prevStock.total,
    snapshotSmallBags: isOldHybrid ? prevStock.total : prevStock.smallBags,
    snapshotBigBags: isOldHybrid ? 0 : prevStock.bigBags,
    effectiveTargetHamaliRate: effectiveIntakeHamaliRate, moveDate: movementDate, storageOnly: true, session,
    input: params.input.confirmation?.yearlyHybridRates ? { yearlyHybridRates: params.input.confirmation.yearlyHybridRates } : undefined,
  });
  const oldBagsCreated = oldBagsBill
    ? await createTargetOldBagsBill({ facilityId, targetGrn: grn, moveDate: movementDate, movementId, oldBagsBill, userId, session })
    : null;

  const fallbackRates = await resolveRepackFallbackRates({
    date: grn.date, commodityId: grn.commodityId, session, effectiveRentType, isHybrid,
    smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice,
  });

  grn.bagType = resultingBagType;
  if (isHybrid) {
    const boundFlat = resolvedHybridRates?.flatRate ?? grn.bagPrice;
    if (boundFlat != null) grn.bagPrice = boundFlat;
    if (resolvedHybridRates?.seasonalRate != null) grn.smallBagPrice = resolvedHybridRates.seasonalRate;
    if (resolvedHybridRates?.monthlyRate != null) grn.bigBagPrice = resolvedHybridRates.monthlyRate;
  }
  if (!isHybrid && fallbackRates) {
    if (grn.smallBagPrice == null && fallbackRates.smallRate > 0) grn.smallBagPrice = fallbackRates.smallRate;
    if (grn.bigBagPrice == null && fallbackRates.bigRate > 0) grn.bigBagPrice = fallbackRates.bigRate;
  }
  if (!grn.rentAmount) grn.hamaliAmount = 0;
  grn.activeMovementId = movementId;
  grn.activeHamaliRate = newRepackHamaliRate;

  const settledThrough = resolveSettledThroughDate({
    effectiveRentType, inwardDate: grn.date, movementDate,
    currentCompletedRentThrough: grn.completedRentThrough,
    settled: Boolean(oldBagsBill && oldBagsBill.amount > 0),
  });
  if (settledThrough) grn.completedRentThrough = settledThrough;
  // Only stock changes here. The GRN read model projects unbilled storage when requested.
  grn.activeNetRent = null;
  return { oldBagsDeliveryId: oldBagsCreated?.deliveryId, oldBagsChallanNumber: oldBagsCreated?.challanNumber, oldBagsBillAmount: oldBagsBill?.amount };
}
