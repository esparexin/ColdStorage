/**
 * internalMovementPayload.helper — pure payload builders for the
 * InternalMovementModal POST bodies.
 *
 * The modal previously inlined both JSON bodies (and duplicated the
 * reason/remarks composition line in each handler) and omitted
 * `Content-Type: application/json`, so Express never parsed them and the
 * canonical zod contracts rejected every merge/transfer with
 * `targetGrnId/sourceGrnIds/remarks: Required`. Builders live here so the
 * exact wire shape is unit-testable against `@cold-storage/contracts`
 * without importing React/CSS.
 */

import type {
  BagType,
  MergeGrnInput,
  OutwardBagCategory,
  PaymentMode,
  SourceBagConfirmation,
  YearlyHybridRates,
} from '@cold-storage/contracts';

export type MergePayload = Omit<MergeGrnInput, 'movementDate' | 'targetBagCategory' | 'sourceBagCategory'> & {
  movementDate: string;
  targetBagCategory?: OutwardBagCategory | BagType;
  sourceBagCategory?: OutwardBagCategory | BagType;
};

export {
  type TransferPayload,
  buildTransferPayload,
  validateTransferPayment,
} from './transferPayload.helper';

/** Single SSOT for the `reason. remarks` audit composition both flows share. */
function composeRemarks(reason: string, remarks?: string): string {
  return remarks?.trim() ? `${reason.trim()}. ${remarks.trim()}` : reason.trim();
}

export function buildMergePayload(
  targetGrnId: string,
  sourceGrnIds: string[],
  reason: string,
  remarks?: string,
  movementDate?: string,
  additionalRentAmount?: number,
  repackedSmallBags?: number,
  repackedBigBags?: number,
  referenceWeight?: number,
  sourcePaymentAmount?: number,
  sourcePaymentMode?: PaymentMode,
  sourceBagCategory?: OutwardBagCategory | BagType,
  sourceQuantity?: number,
  sourceBagPrice?: number,
  sourceSeasonalBagPrice?: number,
  sourceMonthlyBagPrice?: number,
  isRepackSelected?: boolean,
  repackedBagCount?: number,
  destinationChamber?: string,
  targetSmallBags?: number,
  targetBigBags?: number,
  targetBagCategory?: OutwardBagCategory | BagType,
  targetQuantity?: number,
  targetBagPrice?: number,
  targetSeasonalBagPrice?: number,
  targetMonthlyBagPrice?: number,
  partyMark?: string,
  storageMark?: string,
  sourceConfirmations?: Record<string, SourceBagConfirmation>,
  repackBagPrice?: number,
  repackSeasonalBagPrice?: number,
  repackMonthlyBagPrice?: number,
  idempotencyKey?: string,
  yearlyHybridRates?: YearlyHybridRates,
  targetYearlyHybridRates?: YearlyHybridRates,
): MergePayload {
  return {
    targetGrnId,
    sourceGrnIds,
    movementDate: movementDate || new Date().toISOString(),
    remarks: composeRemarks(reason, remarks),
    destinationChamber,
    partyMark: partyMark?.trim() || undefined,
    storageMark: storageMark?.trim() || undefined,
    additionalRentAmount: additionalRentAmount ?? 0,
    isRepackSelected,
    repackedSmallBags,
    repackedBigBags,
    repackedBagCount,
    repackBagPrice,
    repackSeasonalBagPrice,
    repackMonthlyBagPrice,
    targetSmallBags,
    targetBigBags,
    targetBagCategory,
    targetQuantity,
    targetBagPrice,
    targetSeasonalBagPrice,
    targetMonthlyBagPrice,
    sourceConfirmations,
    sourceBagCategory,
    sourceQuantity,
    sourceBagPrice,
    sourceSeasonalBagPrice,
    sourceMonthlyBagPrice,
    referenceWeight,
    sourcePaymentAmount,
    sourcePaymentMode,
    ...(yearlyHybridRates ? { yearlyHybridRates } : {}),
    ...(targetYearlyHybridRates ? { targetYearlyHybridRates } : {}),
    ...(idempotencyKey ? { idempotencyKey } : {}),
  };
}

