import type mongoose from 'mongoose';
import { isHybridBagCategory, resolveEffectiveGrnRentType, type BagType, type MergeGrnInput } from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';
import { resolveTargetOldBagsBill, resolveRepackFallbackRates } from '../target-prior-stock-bill.helper.js';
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
) {
  const {
    facilityId, targetGrn, input, confirmedSmallBags, confirmedBigBags, confirmedTotalBags,
    moveDate, session,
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

  const commodity = await CommodityModel.findOne({ id: targetGrn.commodityId }, null, { session }).lean().exec();
  const effectiveTargetHamaliRate = resolveEffectiveHamaliRate(targetGrn.activeHamaliRate ?? targetGrn.hamaliRate, commodity);

  const repackFallbackRates = await resolveRepackFallbackRates({
    ...targetGrn, session, effectiveRentType: effectiveTargetRentType, isHybrid: isTargetHybrid,
  });
  const oldBagsBill = await resolveTargetOldBagsBill({
    facilityId, targetGrn, effectiveTargetRentType, effectiveBagType,
    input: input.targetYearlyHybridRates ? { ...input, yearlyHybridRates: input.targetYearlyHybridRates } : input,
    isTargetHybrid, confirmedTotalBags, snapshotSmallBags, snapshotBigBags,
    effectiveTargetHamaliRate, moveDate, session, storageOnly: true,
  });
  return { effectiveTargetRentType, repackFallbackRates, oldBagsBill, effectiveTargetHamaliRate };
}
