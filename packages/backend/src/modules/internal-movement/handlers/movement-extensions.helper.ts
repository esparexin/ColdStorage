import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  hybridSubscriptions, resolveHybridAgreement, type RentType,
  extensionSnapshotDate,
  resolveCompletedMergePeriods,
  resolveEffectiveGrnRentType,
  resolvePeriodEffectiveRate,
  resolveSeasonalElapsedPeriods,
  seasonYearForInwardDate,
  type BagType,
  type ExtensionPeriod,
} from '@cold-storage/contracts';
import { RentExtensionModel } from '../../../database/models/rent-extension.model.js';
import { resolveBoundaryExtensionPair } from '../../commodities/commodity-rate-version.helper.js';

export interface FinalizeCompletedExtensionsParams {
  facilityId: string;
  grn: {
    id: string;
    grnNumber: string;
    date: Date;
    commodityId: string;
    bagType: string;
    rentType: string; hamaliRate?: number | null;
    bags: number;
    rentAmount?: number | null;
    rentMonths?: number | null;
    bagPrice?: number | null;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
  };
  confSmall: number;
  confBig: number;
  totalBags: number;
  isHybrid: boolean;
  effectiveBagType?: BagType;
  hybridSeasonalOverride?: number | null;
  hybridMonthlyOverride?: number | null;
  hybridFlatOverride?: number | null;
  movementDate: Date;
  billedKeys: string[];
  existing: Array<{ seasonYear: number; period: ExtensionPeriod }>;
  userId: string;
  session: mongoose.ClientSession;
}

/**
 * Shared SSOT helper persisting completed post-origin periods in `RentExtensionModel`
 * across Ownership Transfer and Sorting Step 1 so future movements/outwards never double-bill.
 */
export async function finalizeCompletedExtensions(
  params: FinalizeCompletedExtensionsParams,
): Promise<string[]> {
  const {
    facilityId, grn, confSmall, confBig, totalBags, isHybrid, effectiveBagType,
    movementDate, billedKeys, existing, userId, session,
  } = params;

  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType as 'Seasonal' | 'Monthly' | 'Seasonal_3M',
    inwardDate: grn.date,
    asOfDate: movementDate,
  });
  if (effectiveRentType !== 'Seasonal' || totalBags <= 0) return [];

  const { completedPeriods } = resolveCompletedMergePeriods({
    inwardDate: grn.date,
    movementDate,
    billedExtensionKeys: billedKeys,
  });
  const firstEligibleKey = resolveSeasonalElapsedPeriods(grn.date, movementDate)[0]?.key;
  const originSeason = seasonYearForInwardDate(grn.date);
  const effBagType: BagType = isHybrid ? 'Hybrid' : (effectiveBagType ?? (grn.bagType as BagType));
  const legacySingle = isHybrid ? null : grn.bagPrice ?? null;
  const createdKeys: string[] = [];
  for (const p of completedPeriods) {
    if (existing.some((e) => e.seasonYear === p.seasonYear && e.period === p.period)) continue;
    if (p.period === 'SEASON' && p.seasonYear === originSeason) continue;

    const snapshotDate = extensionSnapshotDate(p.seasonYear, p.period as ExtensionPeriod);
    const isFirstEligible = firstEligibleKey != null && p.key === firstEligibleKey;
    const grnFallbackPair = !isHybrid && (grn.smallBagPrice != null || grn.bigBagPrice != null)
      ? { smallRate: grn.smallBagPrice ?? grn.bigBagPrice ?? 0, bigRate: grn.bigBagPrice ?? grn.smallBagPrice ?? 0 }
      : null;
    let pair: { smallRate: number; bigRate: number } | null;
    if (isHybrid) {
      const plan = hybridSubscriptions({ ...grn, rentType: grn.rentType as RentType }, snapshotDate,
        resolveHybridAgreement(grn, { bagPrice: params.hybridFlatOverride, seasonalBagPrice: params.hybridSeasonalOverride,
          monthlyBagPrice: params.hybridMonthlyOverride }));
      if (!plan.active?.net) throw new Error(plan.error);
      pair = { smallRate: plan.active.net, bigRate: plan.active.net };
    } else {
      pair = await resolveBoundaryExtensionPair({
        commodityId: grn.commodityId,
        period: p.period as ExtensionPeriod,
        snapshotDate,
        legacySingleRate: legacySingle,
        fallbackPair: grnFallbackPair,
        deductHamali: !isFirstEligible,
      });
    }
    if (!pair || (pair.smallRate <= 0 && pair.bigRate <= 0)) throw new Error('Missing historical rate for ' + p.key);

    const { calculatedAmount, bagRate } = resolvePeriodEffectiveRate({
      period: p.period as ExtensionPeriod,
      bagType: effBagType,
      snapshotSmallBags: isHybrid ? totalBags : confSmall,
      snapshotBigBags: isHybrid ? 0 : confBig,
      smallRate: pair.smallRate,
      bigRate: pair.bigRate,
    });
    if (calculatedAmount <= 0) continue;

    await RentExtensionModel.create([{
      id: `re-${randomUUID()}`,
      facilityId,
      grnId: grn.id,
      grnNumber: grn.grnNumber,
      seasonYear: p.seasonYear,
      period: p.period as ExtensionPeriod,
      snapshotDate,
      snapshotBags: totalBags,
      bagRate,
      calculatedAmount,
      manualAmount: null,
      finalAmount: calculatedAmount,
      overrideReason: null,
      overriddenBy: null,
      overriddenAt: null,
      finalizedBy: userId,
      finalizedAt: movementDate,
    }], { session });
    createdKeys.push(p.key);
  }
  return createdKeys;
}
