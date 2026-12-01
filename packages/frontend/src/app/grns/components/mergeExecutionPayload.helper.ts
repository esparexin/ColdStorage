import type { OperationalBagType, OutwardBagCategory, SourceBagConfirmation } from '@cold-storage/contracts';
import { isHybridBagCategory } from '@cold-storage/contracts';
import type { BagConfirmationValue } from './bagConfirmation.helper';

export interface MergeExecutionPayloadParams {
  repackMode: boolean;
  repackBagType: OperationalBagType;
  repackSmall: number | '';
  repackBig: number | '';
  repackQuantity: number | '';
  repackBagPrice: number | '';
  repackSeasonalBagPrice: number | '';
  repackMonthlyBagPrice: number | '';
  isRepackFilled: boolean;
  isRepackRequired: boolean;
  movedSmall: number;
  movedBig: number;
  totalSourceBags: number;
  primaryConf: BagConfirmationValue;
}

export function buildMergeExecutionPayload(params: MergeExecutionPayloadParams) {
  const {
    repackMode, repackBagType, repackSmall, repackBig, repackQuantity,
    repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
    isRepackFilled, isRepackRequired, totalSourceBags, primaryConf,
  } = params;

  const isSb =
    (!repackMode && (primaryConf.category === 'S/B' || primaryConf.category === 'Small & Big')) ||
    (repackMode && repackBagType === 'S/B');

  const effSmall = repackMode
    ? isRepackFilled && repackBagType === 'S/B' && typeof repackSmall === 'number'
      ? Number(repackSmall)
      : undefined
    : isRepackFilled
      ? Number(repackSmall)
      : typeof primaryConf.smallBags === 'number' ? primaryConf.smallBags : undefined;

  const effBig = repackMode
    ? isRepackFilled && repackBagType === 'S/B' && typeof repackBig === 'number'
      ? Number(repackBig)
      : undefined
    : isRepackFilled
      ? Number(repackBig)
      : typeof primaryConf.bigBags === 'number' ? primaryConf.bigBags : undefined;

  const effQuantity = repackMode
    ? repackBagType === 'Hybrid' && typeof repackQuantity === 'number'
      ? Number(repackQuantity)
      : undefined
    : isHybridBagCategory(primaryConf.category)
      ? totalSourceBags
      : typeof primaryConf.quantity === 'number' ? primaryConf.quantity : undefined;

  const effBagPrice = repackMode
    ? typeof repackBagPrice === 'number' ? repackBagPrice : undefined
    : typeof primaryConf.bagPrice === 'number' ? primaryConf.bagPrice : undefined;

  const effSeasonalPrice = repackMode
    ? typeof repackSeasonalBagPrice === 'number' ? repackSeasonalBagPrice : undefined
    : typeof primaryConf.seasonalBagPrice === 'number' ? primaryConf.seasonalBagPrice : undefined;

  const effMonthlyPrice = repackMode
    ? typeof repackMonthlyBagPrice === 'number' ? repackMonthlyBagPrice : undefined
    : typeof primaryConf.monthlyBagPrice === 'number' ? primaryConf.monthlyBagPrice : undefined;

  const effRepackedBagCount =
    repackMode && isRepackFilled
      ? repackBagType === 'Hybrid'
        ? (typeof repackQuantity === 'number' ? Number(repackQuantity) : undefined)
        : (typeof repackSmall === 'number' ? Number(repackSmall) : 0) +
          (typeof repackBig === 'number' ? Number(repackBig) : 0)
      : undefined;

  const resolvedCategory: OutwardBagCategory | undefined = repackMode
    ? repackBagType
    : !isSb || isRepackRequired || isRepackFilled || typeof primaryConf.smallBags === 'number'
      ? primaryConf.category
      : undefined;

  return {
    effSmall,
    effBig,
    effQuantity,
    effBagPrice,
    effSeasonalPrice,
    effMonthlyPrice,
    effRepackedBagCount,
    resolvedCategory,
  };
}

export function formatSourceConfirmations(
  sourceConfirmations: Record<string, BagConfirmationValue>,
): Record<string, SourceBagConfirmation> {
  const formatted: Record<string, SourceBagConfirmation> = {};
  for (const [srcId, conf] of Object.entries(sourceConfirmations)) {
    if (!conf) continue;
    const small = typeof conf.smallBags === 'number' ? conf.smallBags : (typeof conf.confirmedSmallBags === 'number' ? conf.confirmedSmallBags : undefined);
    const big = typeof conf.bigBags === 'number' ? conf.bigBags : (typeof conf.confirmedBigBags === 'number' ? conf.confirmedBigBags : undefined);
    const qty = typeof conf.quantity === 'number' ? conf.quantity : undefined;
    const price = typeof conf.bagPrice === 'number' ? conf.bagPrice : undefined;
    const sPrice = typeof conf.seasonalBagPrice === 'number' ? conf.seasonalBagPrice : undefined;
    const mPrice = typeof conf.monthlyBagPrice === 'number' ? conf.monthlyBagPrice : undefined;
    formatted[srcId] = {
      category: conf.category,
      smallBags: small,
      bigBags: big,
      quantity: qty,
      bagPrice: price,
      seasonalBagPrice: sPrice,
      monthlyBagPrice: mPrice,
    };
  }
  return formatted;
}
