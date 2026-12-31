import type {
  Grn,
  OperationalBagType,
  OutwardBagCategory,
  PaymentMode,
  SourceBagConfirmation,
  YearlyHybridRates,
} from '@cold-storage/contracts';
import { isHybridBagCategory } from '@cold-storage/contracts';
import type { BagConfirmationValue } from './bagConfirmation.helper';

export type MergeExecuteHandler = (
  targetGrnId: string, sourceGrnIds: string[], reason: string, remarks?: string, movementDate?: string,
  additionalRentAmount?: number, repackedSmallBags?: number, repackedBigBags?: number, referenceWeight?: number,
  sourcePaymentAmount?: number, sourcePaymentMode?: PaymentMode, sourceBagCategory?: OutwardBagCategory,
  sourceQuantity?: number, sourceBagPrice?: number, sourceSeasonalBagPrice?: number, sourceMonthlyBagPrice?: number,
  isRepackSelected?: boolean, repackedBagCount?: number, destinationChamber?: string,
  targetSmallBags?: number, targetBigBags?: number, targetBagCategory?: OutwardBagCategory,
  targetQuantity?: number, targetBagPrice?: number, targetSeasonalBagPrice?: number,
  targetMonthlyBagPrice?: number,
  partyMark?: string, storageMark?: string,
  sourceConfirmations?: Record<string, SourceBagConfirmation>,
  repackBagPrice?: number, repackSeasonalBagPrice?: number, repackMonthlyBagPrice?: number,
  idempotencyKey?: string, yearlyHybridRates?: YearlyHybridRates, targetYearlyHybridRates?: YearlyHybridRates,
) => Promise<void>;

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

  const effBagPrice = typeof primaryConf.bagPrice === 'number' ? primaryConf.bagPrice : undefined;
  const effSeasonalPrice = typeof primaryConf.seasonalBagPrice === 'number' ? primaryConf.seasonalBagPrice : undefined;
  const effMonthlyPrice = typeof primaryConf.monthlyBagPrice === 'number' ? primaryConf.monthlyBagPrice : undefined;

  const effRepackBagPrice = repackMode && typeof repackBagPrice === 'number' ? repackBagPrice : undefined;
  const effRepackSeasonalPrice = repackMode && typeof repackSeasonalBagPrice === 'number' ? repackSeasonalBagPrice : undefined;
  const effRepackMonthlyPrice = repackMode && typeof repackMonthlyBagPrice === 'number' ? repackMonthlyBagPrice : undefined;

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
    effRepackBagPrice,
    effRepackSeasonalPrice,
    effRepackMonthlyPrice,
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
    const yr = conf.yearlyHybridRates && Object.keys(conf.yearlyHybridRates).length > 0 ? conf.yearlyHybridRates : undefined;
    formatted[srcId] = {
      category: conf.category,
      smallBags: small,
      bigBags: big,
      quantity: qty,
      bagPrice: price,
      seasonalBagPrice: sPrice,
      monthlyBagPrice: mPrice,
      ...(yr ? { yearlyHybridRates: yr } : {}),
    };
  }
  return formatted;
}

/** Derives target GRN composition/pricing fields for merge submission when target confirmation is editable. */
export function buildTargetMergeExecutionFields(params: {
  isTargetLiveSubscription?: boolean;
  targetGrn: Pick<Grn, 'isCompositionVerified'>;
  targetConfirmation: BagConfirmationValue;
  targetCurrentRemaining: number;
}) {
  const { targetGrn, targetConfirmation, targetCurrentRemaining } = params;
  const skipTargetComposition = Boolean(targetGrn.isCompositionVerified);
  return {
    tSmall: !skipTargetComposition && targetConfirmation.category !== 'Hybrid' && typeof targetConfirmation.smallBags === 'number' ? targetConfirmation.smallBags : undefined,
    tBig: !skipTargetComposition && targetConfirmation.category !== 'Hybrid' && typeof targetConfirmation.bigBags === 'number' ? targetConfirmation.bigBags : undefined,
    tCat: !skipTargetComposition ? targetConfirmation.category : undefined,
    tQty: !skipTargetComposition && targetConfirmation.category === 'Hybrid' ? (typeof targetConfirmation.quantity === 'number' ? targetConfirmation.quantity : targetCurrentRemaining) : undefined,
    tPrice: !skipTargetComposition && typeof targetConfirmation.bagPrice === 'number' ? targetConfirmation.bagPrice : undefined,
    tSeasonalPrice: !skipTargetComposition && typeof targetConfirmation.seasonalBagPrice === 'number' ? targetConfirmation.seasonalBagPrice : undefined,
    tMonthlyPrice: !skipTargetComposition && typeof targetConfirmation.monthlyBagPrice === 'number' ? targetConfirmation.monthlyBagPrice : undefined,
    tYearlyHybridRates: targetConfirmation.yearlyHybridRates && Object.keys(targetConfirmation.yearlyHybridRates).length > 0 ? targetConfirmation.yearlyHybridRates : undefined,
  };
}

/** Builds the ordered positional argument tuple expected by MergeExecuteHandler. */
export function buildMergeExecuteArgs(params: {
  targetGrnId: string;
  selectedSourceIds: string[];
  reason: string;
  remarks: string;
  movementDate: string;
  referenceWeight: number | '';
  effectiveChamber: string;
  partyMark: string;
  targetGrn: Pick<Grn, 'isCompositionVerified' | 'storageMark' | 'grnNumber'>;
  targetConfirmation: BagConfirmationValue;
  targetCurrentRemaining: number;
  isTargetLiveSubscription: boolean;
  sourceConfirmations: Record<string, BagConfirmationValue>;
  payloadParams: MergeExecutionPayloadParams;
  idempotencyKey?: string;
}): Parameters<MergeExecuteHandler> {
  const {
    targetGrnId, selectedSourceIds, reason, remarks, movementDate, referenceWeight,
    effectiveChamber, partyMark, targetGrn, targetConfirmation, targetCurrentRemaining,
    isTargetLiveSubscription, sourceConfirmations, payloadParams, idempotencyKey,
  } = params;
  const p = buildMergeExecutionPayload(payloadParams);
  const t = buildTargetMergeExecutionFields({
    isTargetLiveSubscription, targetGrn, targetConfirmation, targetCurrentRemaining,
  });
  return [
    targetGrnId, selectedSourceIds, reason.trim(), remarks.trim() || undefined, movementDate, 0,
    p.effSmall, p.effBig,
    typeof referenceWeight === 'number' && referenceWeight > 0 ? referenceWeight : undefined,
    undefined, undefined, p.resolvedCategory, p.effQuantity, p.effBagPrice, p.effSeasonalPrice,
    p.effMonthlyPrice, payloadParams.repackMode, p.effRepackedBagCount, effectiveChamber,
    t.tSmall, t.tBig, t.tCat, t.tQty, t.tPrice, t.tSeasonalPrice, t.tMonthlyPrice,
    partyMark.trim() || undefined, (targetGrn.storageMark || targetGrn.grnNumber || '').trim() || undefined,
    formatSourceConfirmations(sourceConfirmations),
    p.effRepackBagPrice, p.effRepackSeasonalPrice, p.effRepackMonthlyPrice, idempotencyKey,
    payloadParams.primaryConf.yearlyHybridRates && Object.keys(payloadParams.primaryConf.yearlyHybridRates).length > 0 ? payloadParams.primaryConf.yearlyHybridRates : undefined,
    t.tYearlyHybridRates,
  ];
}
