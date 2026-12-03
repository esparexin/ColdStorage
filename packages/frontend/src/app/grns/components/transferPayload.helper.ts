import type {
  BagType,
  OutwardBagCategory,
  TransferOwnershipInput,
  TransferPaymentDecision,
  TransferSettlementDetails,
} from '@cold-storage/contracts';

export type TransferPayload = Omit<TransferOwnershipInput, 'movementDate' | 'sourceBagCategory'> & {
  movementDate: string;
  sourceBagCategory?: OutwardBagCategory | BagType;
};

export interface TransferConfirmationArg {
  confirmedSmallBags?: number;
  confirmedBigBags?: number;
  sourceBagCategory?: OutwardBagCategory;
  sourceQuantity?: number;
  sourceBagPrice?: number;
  sourceSeasonalBagPrice?: number;
  sourceMonthlyBagPrice?: number;
}

export interface TransferRepackArg {
  destinationChamber?: string;
  resultingBagType?: BagType;
  repackedSmallBags?: number;
  repackedBigBags?: number;
  repackedQuantity?: number;
  referenceWeight?: number;
  partyMark?: string;
}

export type ExecuteTransferFn = (
  newCustomerId: string,
  movementDate: string,
  reason: string,
  remarks?: string,
  paymentDecision?: TransferPaymentDecision,
  settlementDetails?: TransferSettlementDetails,
  confirmation?: TransferConfirmationArg,
  repack?: TransferRepackArg,
) => Promise<void>;

function composeTransferRemarks(reason: string, remarks?: string): string {
  const parts: string[] = [];
  if (reason && reason.trim()) parts.push(reason.trim());
  if (remarks && remarks.trim()) parts.push(remarks.trim());
  return parts.join(' — ') || 'Internal Movement';
}

export function buildTransferPayload(
  grnId: string,
  newCustomerId: string,
  reason: string,
  remarks?: string,
  movementDate?: string,
  paymentDecision?: TransferPaymentDecision,
  settlementDetails?: TransferSettlementDetails,
  confirmation?: Omit<TransferConfirmationArg, 'sourceBagCategory'> & {
    sourceBagCategory?: OutwardBagCategory | BagType;
  },
  repack?: TransferRepackArg,
): TransferPayload {
  return {
    grnId,
    newCustomerId,
    movementDate: movementDate || new Date().toISOString(),
    remarks: composeTransferRemarks(reason, remarks),
    paymentDecision: paymentDecision || 'AGREED_PENDING',
    settlementDetails,
    confirmedSmallBags: confirmation?.confirmedSmallBags,
    confirmedBigBags: confirmation?.confirmedBigBags,
    sourceBagCategory: confirmation?.sourceBagCategory,
    sourceQuantity: confirmation?.sourceQuantity,
    sourceBagPrice: confirmation?.sourceBagPrice,
    sourceSeasonalBagPrice: confirmation?.sourceSeasonalBagPrice,
    sourceMonthlyBagPrice: confirmation?.sourceMonthlyBagPrice,
    destinationChamber: repack?.destinationChamber,
    partyMark: repack?.partyMark?.trim() || undefined,
    resultingBagType: repack?.resultingBagType,
    repackedSmallBags: repack?.repackedSmallBags,
    repackedBigBags: repack?.repackedBigBags,
    repackedQuantity: repack?.repackedQuantity,
    referenceWeight: repack?.referenceWeight,
  };
}

export function buildTransferExecutionArgs(params: {
  isHybrid: boolean;
  sourceBagCategory?: OutwardBagCategory;
  remainingBags: number;
  sourceBagPrice?: number | '';
  sourceSeasonalBagPrice?: number | '';
  sourceMonthlyBagPrice?: number | '';
  confirmedSmallBags?: number | '';
  confirmedBigBags?: number | '';
  destinationChamber: string;
  resultingBagType: BagType;
  repackedSmallBags?: number | '';
  repackedBigBags?: number | '';
  repackedQuantity?: number | '';
  referenceWeight?: number | '';
  partyMark: string;
}) {
  const conf = params.isHybrid ? {
    sourceBagCategory: params.sourceBagCategory || undefined,
    sourceQuantity: params.remainingBags,
    sourceBagPrice: typeof params.sourceBagPrice === 'number' ? params.sourceBagPrice : undefined,
    sourceSeasonalBagPrice: typeof params.sourceSeasonalBagPrice === 'number' ? params.sourceSeasonalBagPrice : undefined,
    sourceMonthlyBagPrice: typeof params.sourceMonthlyBagPrice === 'number' ? params.sourceMonthlyBagPrice : undefined,
  } : typeof params.confirmedSmallBags === 'number' && typeof params.confirmedBigBags === 'number'
    ? { confirmedSmallBags: params.confirmedSmallBags, confirmedBigBags: params.confirmedBigBags } : undefined;

  const repack = {
    destinationChamber: params.destinationChamber.trim(),
    resultingBagType: params.resultingBagType,
    repackedSmallBags: params.resultingBagType === 'Hybrid' ? undefined : (typeof params.repackedSmallBags === 'number' ? params.repackedSmallBags : undefined),
    repackedBigBags: params.resultingBagType === 'Hybrid' ? undefined : (typeof params.repackedBigBags === 'number' ? params.repackedBigBags : undefined),
    repackedQuantity: params.resultingBagType === 'Hybrid' ? (typeof params.repackedQuantity === 'number' ? params.repackedQuantity : undefined) : undefined,
    referenceWeight: typeof params.referenceWeight === 'number' && params.referenceWeight > 0 ? params.referenceWeight : undefined,
    partyMark: params.partyMark.trim() || undefined,
  };

  return { conf, repack };
}

export function validateTransferPayment(
  decision: string,
  amount?: number,
  pending?: number,
): string | null {
  if (decision !== 'AGREED_PENDING' && decision !== 'SETTLE_NOW') {
    return 'Invalid payment decision.';
  }
  if (typeof amount === 'number' && amount > 0 && typeof pending === 'number' && amount > pending) {
    return `Payment cannot exceed pending balance of ₹${pending.toLocaleString('en-IN')}.`;
  }
  return null;
}
