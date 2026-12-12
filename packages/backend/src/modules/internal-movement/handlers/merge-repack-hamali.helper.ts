import type mongoose from 'mongoose';
import {
  calculateRepackHamaliSummary,
  resolveCommodityHamaliRate,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';

export interface RepackHamaliResolution {
  isRepackingSelected: boolean;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  repackHamaliBags: number;
  repackHamaliRate: number;
  repackHamaliCharge: number;
}

/** Capture the rate for the new bag lifecycle. No internal Hamali receivable. */
export async function resolveMergeRepackHamali(params: {
  commodityId: string;
  targetHamaliRate?: number | null;
  isRepackSelected?: boolean;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  repackedSmallBags?: number | null;
  repackedBigBags?: number | null;
  repackedBagCount?: number | null;
  totalMovedBags: number;
  session: mongoose.ClientSession;
}): Promise<RepackHamaliResolution> {
  const {
    commodityId, targetHamaliRate, isRepackSelected, repackedSmallBags,
    repackedBigBags, repackedBagCount, totalMovedBags, session,
  } = params;
  if (!isRepackSelected || totalMovedBags <= 0) {
    return { isRepackingSelected: false, hamaliGenerationMode: null, repackHamaliBags: 0, repackHamaliRate: 0, repackHamaliCharge: 0 };
  }

  // Calculate actual bags handled
  const actualRepackedBags =
    repackedBagCount != null && repackedBagCount > 0
      ? repackedBagCount
      : typeof repackedSmallBags === 'number' && typeof repackedBigBags === 'number'
        ? repackedSmallBags + repackedBigBags
        : totalMovedBags;

  if (actualRepackedBags <= 0) {
    return { isRepackingSelected: Boolean(isRepackSelected), hamaliGenerationMode: 'DEFER', repackHamaliBags: 0, repackHamaliRate: 0, repackHamaliCharge: 0 };
  }

  const commodity = await CommodityModel.findOne({ id: commodityId }, null, { session }).lean().exec();
  const rate = resolveCommodityHamaliRate(commodity, targetHamaliRate);
  const effectiveMode = 'DEFER';
  const summary = calculateRepackHamaliSummary({
    isRepackSelected: true,
    bagType: 'S/B',
    smallBags: actualRepackedBags,
    bigBags: 0,
    hamaliRate: rate,
  });

  return {
    isRepackingSelected: summary.isRepackSelected,
    hamaliGenerationMode: effectiveMode,
    repackHamaliBags: summary.totalBags,
    repackHamaliRate: summary.hamaliRate,
    repackHamaliCharge: summary.hamaliCharge,
  };
}
