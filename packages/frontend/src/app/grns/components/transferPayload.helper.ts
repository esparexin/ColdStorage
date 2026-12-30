import type {
  BagType,
  OutwardBagCategory,
  TransferOwnershipInput,
  TransferPaymentDecision,
  TransferSettlementDetails,
  YearlyHybridRates,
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
  yearlyHybridRates?: YearlyHybridRates;
}

export interface TransferRepackArg {
  destinationChamber?: string;
  resultingBagType?: BagType;
  isRepackSelected?: boolean;
  repackedSmallBags?: number;
  repackedBigBags?: number;
  repackedQuantity?: number;
  repackBagPrice?: number;
  repackSeasonalBagPrice?: number;
  repackMonthlyBagPrice?: number;
  referenceWeight?: number;
  partyMark?: string;
  idempotencyKey?: string;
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
    ...(confirmation?.yearlyHybridRates ? { yearlyHybridRates: confirmation.yearlyHybridRates } : {}),
    destinationChamber: repack?.destinationChamber,
    partyMark: repack?.partyMark?.trim() || undefined,
    isRepackSelected: repack?.isRepackSelected,
    resultingBagType: repack?.resultingBagType,
    repackedSmallBags: repack?.repackedSmallBags,
    repackedBigBags: repack?.repackedBigBags,
    repackedQuantity: repack?.repackedQuantity,
    repackBagPrice: repack?.repackBagPrice,
    repackSeasonalBagPrice: repack?.repackSeasonalBagPrice,
    repackMonthlyBagPrice: repack?.repackMonthlyBagPrice,
    referenceWeight: repack?.referenceWeight,
    idempotencyKey: repack?.idempotencyKey,
  };
}

export function buildTransferExecutionArgs(params: {
  isHybrid: boolean;
  sourceBagCategory?: OutwardBagCategory;
  remainingBags: number;
  sourceBagPrice?: number | '';
  sourceSeasonalBagPrice?: number | '';
  sourceMonthlyBagPrice?: number | '';
  yearlyHybridRates?: YearlyHybridRates;
  confirmedSmallBags?: number | '';
  confirmedBigBags?: number | '';
  destinationChamber: string;
  resultingBagType: BagType;
  isRepackSelected?: boolean;
  repackedSmallBags?: number | '';
  repackedBigBags?: number | '';
  repackedQuantity?: number | '';
  repackBagPrice?: number | '';
  repackSeasonalBagPrice?: number | '';
  repackMonthlyBagPrice?: number | '';
  referenceWeight?: number | '';
  partyMark: string;
  idempotencyKey?: string;
}) {
  const conf: TransferConfirmationArg | undefined = params.isHybrid ? {
    sourceBagCategory: params.sourceBagCategory || undefined,
    sourceQuantity: params.remainingBags,
    sourceBagPrice: typeof params.sourceBagPrice === 'number' ? params.sourceBagPrice : undefined,
    sourceSeasonalBagPrice: typeof params.sourceSeasonalBagPrice === 'number' ? params.sourceSeasonalBagPrice : undefined,
    sourceMonthlyBagPrice: typeof params.sourceMonthlyBagPrice === 'number' ? params.sourceMonthlyBagPrice : undefined,
    ...(params.yearlyHybridRates && Object.keys(params.yearlyHybridRates).length > 0 ? { yearlyHybridRates: params.yearlyHybridRates } : {}),
  } : typeof params.confirmedSmallBags === 'number' && typeof params.confirmedBigBags === 'number'
    ? { confirmedSmallBags: params.confirmedSmallBags, confirmedBigBags: params.confirmedBigBags } : undefined;

  const isRepack = params.isRepackSelected;
  const includeRepackCounts = isRepack !== false;
  const repack: TransferRepackArg = {
    destinationChamber: params.destinationChamber.trim(),
    resultingBagType: params.resultingBagType,
    ...(isRepack !== undefined ? { isRepackSelected: isRepack } : {}),
    repackedSmallBags: includeRepackCounts && params.resultingBagType !== 'Hybrid' && typeof params.repackedSmallBags === 'number' ? params.repackedSmallBags : undefined,
    repackedBigBags: includeRepackCounts && params.resultingBagType !== 'Hybrid' && typeof params.repackedBigBags === 'number' ? params.repackedBigBags : undefined,
    repackedQuantity: includeRepackCounts && params.resultingBagType === 'Hybrid' && typeof params.repackedQuantity === 'number' ? params.repackedQuantity : undefined,
    ...(includeRepackCounts && typeof params.repackBagPrice === 'number' && params.repackBagPrice > 0 ? { repackBagPrice: params.repackBagPrice } : {}),
    ...(includeRepackCounts && typeof params.repackSeasonalBagPrice === 'number' && params.repackSeasonalBagPrice > 0 ? { repackSeasonalBagPrice: params.repackSeasonalBagPrice } : {}),
    ...(includeRepackCounts && typeof params.repackMonthlyBagPrice === 'number' && params.repackMonthlyBagPrice > 0 ? { repackMonthlyBagPrice: params.repackMonthlyBagPrice } : {}),
    referenceWeight: typeof params.referenceWeight === 'number' && params.referenceWeight > 0 ? params.referenceWeight : undefined,
    partyMark: params.partyMark.trim() || undefined,
    ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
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
