import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  calculateHamaliAmount,
  deriveBagPrice,
  extensionSnapshotDate,
  isHybridBagCategory,
  resolveCompletedMergePeriods,
  resolveEffectiveGrnRentType,
  resolvePeriodEffectiveRate,
  seasonYearForInwardDate,
  totalRentDue,
  type BagType,
  type ExtensionPeriod,
  type MergeGrnInput,
  type RentType,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { RentExtensionModel } from '../../../database/models/rent-extension.model.js';
import { commodityRateService } from '../../commodities/commodity-rate.service.js';
import { resolveBoundaryExtensionPair } from '../../commodities/commodity-rate-version.helper.js';
import { resolveEffectiveHamaliRate, resolvePriorLifecycleBillingState } from '../../common/hamali-resolution.js';
import { rentExtensionRepository } from '../../rent/rent-extension.repository.js';
import { resolveUnbilledSettlementDelta } from '../movement-challan.helper.js';
import { resolveTargetOldBagsBill, type TargetOldBagsBillSummary } from '../target-prior-stock-bill.helper.js';
import type { MergeSourceGrn } from './merge-grn.helper.js';

export interface FinalizeTargetCompletedPeriodsParams {
  facilityId: string;
  targetGrn: MergeSourceGrn & { rentMonths?: number | null; commodityName?: string | null };
  input: MergeGrnInput;
  confirmedSmallBags: number;
  confirmedBigBags: number;
  confirmedTotalBags: number;
  moveDate: Date;
  userId: string;
  session: mongoose.ClientSession;
}

/** Idempotently finalizes completed pre-merge periods on the surviving Target GRN before updating stock/rates. */
export async function finalizeTargetCompletedMergePeriods(
  params: FinalizeTargetCompletedPeriodsParams,
): Promise<{
  lockHamaliRate?: number;
  lockHamaliAmount?: number;
  effectiveTargetRentType: RentType;
  repackFallbackRates: { smallRate: number; bigRate: number } | null;
  oldBagsBill: TargetOldBagsBillSummary;
  priorActiveDeliveredRent: number;
}> {
  const {
    facilityId, targetGrn, input, confirmedSmallBags, confirmedBigBags, confirmedTotalBags,
    moveDate, userId, session,
  } = params;

  const effectiveTargetRentType = resolveEffectiveGrnRentType({
    rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: moveDate,
  });
  const isTargetHybrid =
    targetGrn.bagType === 'Hybrid' ||
    input.targetBagType === 'Hybrid' ||
    isHybridBagCategory(input.targetBagCategory);
  const effectiveBagType: BagType = isTargetHybrid ? 'Hybrid' : (input.targetBagType ?? targetGrn.bagType);
  const snapshotSmallBags = isTargetHybrid ? confirmedTotalBags : confirmedSmallBags;
  const snapshotBigBags = isTargetHybrid ? 0 : confirmedBigBags;

  let completedRent = 0;

  if (effectiveTargetRentType === 'Seasonal' && confirmedTotalBags > 0) {
    const existing = await rentExtensionRepository.findExtensionsByGrn(facilityId, targetGrn.id, session);
    const { completedPeriods } = resolveCompletedMergePeriods({
      inwardDate: targetGrn.date, movementDate: moveDate,
    });
    const originSeason = seasonYearForInwardDate(targetGrn.date);
    const legacySingle = isTargetHybrid
      ? null
      : (targetGrn.bagPrice ??
        deriveBagPrice({
          rentType: effectiveTargetRentType, bags: targetGrn.bags, bagPrice: targetGrn.bagPrice,
          rentMonths: targetGrn.rentMonths ?? null, rentAmount: targetGrn.rentAmount,
        }) ??
        null);

    for (const p of completedPeriods) {
      const snapshot = existing.find((e) => e.seasonYear === p.seasonYear && e.period === p.period);
      if (snapshot) {
        completedRent = totalRentDue(completedRent, [snapshot.finalAmount]);
        continue;
      }
      if (p.period === 'SEASON' && p.seasonYear === originSeason && (targetGrn.rentAmount ?? 0) > 0) {
        // When repacking updates targetGrn.rentAmount for the new active period, preserve the completed origin SEASON bill.
        if (!input.isRepackSelected) {
          completedRent = totalRentDue(completedRent, [targetGrn.rentAmount]);
          continue;
        }
        const seasonAmt = Number(targetGrn.rentAmount);
        await RentExtensionModel.create([{
          id: `re-${randomUUID()}`, facilityId, grnId: targetGrn.id, grnNumber: targetGrn.grnNumber,
          seasonYear: p.seasonYear, period: 'SEASON', snapshotDate: extensionSnapshotDate(p.seasonYear, 'SEASON'),
          snapshotBags: confirmedTotalBags, bagRate: Number((seasonAmt / confirmedTotalBags).toFixed(2)),
          calculatedAmount: seasonAmt, manualAmount: null, finalAmount: seasonAmt,
          overrideReason: 'Historical origin season preserved prior to merge repacking',
          overriddenBy: null, overriddenAt: null, finalizedBy: userId, finalizedAt: moveDate,
        }], { session });
        completedRent = totalRentDue(completedRent, [seasonAmt]);
        continue;
      }

      const overrideRate =
        p.period === 'SEASON'
          ? (input.targetSeasonalBagPrice ?? input.targetBagPrice ?? null)
          : (input.targetMonthlyBagPrice ?? input.targetBagPrice ?? null);
      const grnFallbackPair = !isTargetHybrid && (targetGrn.smallBagPrice != null || targetGrn.bigBagPrice != null)
        ? { smallRate: targetGrn.smallBagPrice ?? targetGrn.bigBagPrice ?? 0, bigRate: targetGrn.bigBagPrice ?? targetGrn.smallBagPrice ?? 0 }
        : null;
      const pair: { smallRate: number; bigRate: number } | null = isTargetHybrid
        ? (typeof overrideRate === 'number' && overrideRate > 0 ? { smallRate: overrideRate, bigRate: overrideRate } : null)
        : await resolveBoundaryExtensionPair({
            commodityId: targetGrn.commodityId,
            period: p.period as ExtensionPeriod,
            snapshotDate: extensionSnapshotDate(p.seasonYear, p.period as ExtensionPeriod),
            legacySingleRate: legacySingle,
            fallbackPair: grnFallbackPair,
            deductHamali: true,
          });
      if (!pair || (pair.smallRate <= 0 && pair.bigRate <= 0)) continue;

      const { calculatedAmount, bagRate } = resolvePeriodEffectiveRate({
        period: p.period as ExtensionPeriod, bagType: effectiveBagType,
        snapshotSmallBags, snapshotBigBags, smallRate: pair.smallRate, bigRate: pair.bigRate,
      });
      if (calculatedAmount <= 0) continue;

      await RentExtensionModel.create([{
        id: `re-${randomUUID()}`, facilityId, grnId: targetGrn.id, grnNumber: targetGrn.grnNumber,
        seasonYear: p.seasonYear, period: p.period as ExtensionPeriod,
        snapshotDate: extensionSnapshotDate(p.seasonYear, p.period as ExtensionPeriod),
        snapshotBags: confirmedTotalBags, bagRate, calculatedAmount, manualAmount: null, finalAmount: calculatedAmount,
        overrideReason: null, overriddenBy: null, overriddenAt: null, finalizedBy: userId, finalizedAt: moveDate,
      }], { session });
      completedRent = totalRentDue(completedRent, [calculatedAmount]);
    }
  }

  const commodity = await CommodityModel.findOne({ id: targetGrn.commodityId }, null, { session }).lean().exec();
  const effectiveTargetHamaliRate = resolveEffectiveHamaliRate(targetGrn.hamaliRate, commodity);

  let lockHamaliRate: number | undefined;
  let lockHamaliAmount: number | undefined;
  if (targetGrn.hamaliAmount == null && confirmedTotalBags > 0 && effectiveTargetHamaliRate > 0) {
    lockHamaliRate = effectiveTargetHamaliRate;
    lockHamaliAmount = calculateHamaliAmount(confirmedTotalBags, effectiveTargetHamaliRate);
  }

  const hasExplicitRepackCounts = Boolean(
    input.isRepackSelected &&
    (input.repackedSmallBags != null || input.repackedBigBags != null || input.repackedBagCount != null || input.sourceQuantity != null),
  );

  const needsRateFallback = Boolean(
    hasExplicitRepackCounts &&
    !isTargetHybrid &&
    targetGrn.smallBagPrice == null && targetGrn.bigBagPrice == null && targetGrn.bagPrice == null,
  );
  const repackFallbackRates = needsRateFallback
    ? await commodityRateService.resolvePeriodPair(
      targetGrn.commodityId, effectiveTargetRentType === 'Monthly' ? 'JANUARY' : 'SEASON', null,
    )
    : null;

  // Seasonal extensions already own these charges. Bill only the uncovered completed
  // amount, never the surviving GRN's active subscription or another Hamali charge.
  const prior = effectiveTargetRentType !== 'Seasonal'
    ? await resolveTargetOldBagsBill({
      facilityId, targetGrn, input, effectiveTargetRentType, effectiveBagType, isTargetHybrid,
      confirmedTotalBags, snapshotSmallBags, snapshotBigBags, effectiveTargetHamaliRate, moveDate, session,
    })
    : null;
  const totalObligation = prior?.netRentAmount ?? completedRent;
  const amount = totalObligation > 0
    ? await resolveUnbilledSettlementDelta({ facilityId, grnId: targetGrn.id, totalObligation, session })
    : 0;
  const oldBagsBill: TargetOldBagsBillSummary = {
    amount, netRentAmount: amount, hamaliAmount: 0, hamaliRate: 0, hamaliBags: 0,
    bagType: effectiveBagType, smallBags: snapshotSmallBags, bigBags: snapshotBigBags,
  };
  const priorState = hasExplicitRepackCounts
    ? await resolvePriorLifecycleBillingState({
      facilityId, grnId: targetGrn.id, activeMovementId: (targetGrn as { activeMovementId?: string | null }).activeMovementId ?? null,
      movementDate: moveDate, isMonthly: effectiveTargetRentType === 'Monthly', session,
    })
    : { priorActiveDeliveredRent: 0 };

  return {
    lockHamaliRate, lockHamaliAmount,
    effectiveTargetRentType, repackFallbackRates, oldBagsBill,
    priorActiveDeliveredRent: priorState.priorActiveDeliveredRent,
  };
}
