import type mongoose from 'mongoose';
import {
  resolveEffectiveHamaliRate,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';

export interface RepackHamaliResolution {
  isRepackingSelected: boolean;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  repackHamaliBags: number;
  repackHamaliRate: number;
  repackHamaliCharge: number;
}

export async function resolveMergeRepackHamali(params: {
  commodityId: string;
  movementDate?: Date; targetHamaliRate?: number | null;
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
  const rate = resolveEffectiveHamaliRate(targetHamaliRate, commodity);
  return {
    isRepackingSelected: true, hamaliGenerationMode: 'DEFER',
    repackHamaliBags: actualRepackedBags, repackHamaliRate: rate, repackHamaliCharge: 0,
  };
}
