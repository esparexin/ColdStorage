import {
  classifyChallanBillKind,
  isHybridBagCategory,
  isMovementSettlementBillId,
  resolveSeasonalElapsedPeriods,
  seasonYearForInwardDate,
  type ChallanBillKind,
  type DeliveryChallan,
  type OutwardBagCategory,
  type RentSummaryDto,
} from '@cold-storage/contracts';

export type RentSummaryPayment = RentSummaryDto['payments'][number];

export type { OutwardBagCategory };

export function resolveOutwardEffectiveBagType(
  delivery: Pick<DeliveryChallan, 'bagCategory' | 'bagType' | 'smallBags' | 'bigBags'>,
  accountBagType?: string | null,
): string | null {
  if (delivery.bagCategory || delivery.bagType) return delivery.bagCategory ?? delivery.bagType ?? null;
  if (delivery.smallBags > 0) return delivery.bigBags > 0 ? 'S/B' : 'S';
  return accountBagType ?? null;
}

export function categorizeOutwardBags(smallBags: number, bigBags: number, bagType?: string | null): OutwardBagCategory {
  if (isHybridBagCategory(bagType)) return 'Hybrid';
  if (smallBags > 0 && bigBags === 0) return 'Small';
  if (bigBags > 0 && smallBags === 0) return 'Big';
  return 'Small & Big';
}

export function formatOutwardBagBreakdown(smallBags: number, bigBags: number, bagType?: string | null): string {
  const category = categorizeOutwardBags(smallBags, bigBags, bagType);
  const total = smallBags + bigBags;
  if (category === 'Hybrid') return `${total.toLocaleString('en-IN')} Hybrid bags`;
  if (category === 'Small') return `${total.toLocaleString('en-IN')} Small bags`;
  if (category === 'Big') return `${total.toLocaleString('en-IN')} Big bags`;
  return `${total.toLocaleString('en-IN')} bags (${smallBags.toLocaleString('en-IN')} S + ${bigBags.toLocaleString('en-IN')} B)`;
}

export function formatGatePassBagSummary(
  delivery: Pick<DeliveryChallan, 'totalBags' | 'smallBags' | 'bigBags' | 'bagCategory' | 'bagType'>,
  accountBagType?: string | null,
): string {
  return isHybridBagCategory(resolveOutwardEffectiveBagType(delivery, accountBagType))
    ? `${delivery.totalBags} (Hybrid)`
    : `${delivery.totalBags} (${delivery.smallBags} Small / ${delivery.bigBags} Big)`;
}

export function deriveOutwardPeriodLabel(
  inwardDate: Date | string,
  deliveryDate: Date | string,
): string {
  const periods = resolveSeasonalElapsedPeriods(inwardDate, deliveryDate);
  if (periods.length === 0) {
    const originSeason = seasonYearForInwardDate(new Date(inwardDate));
    return `Season ${originSeason}`;
  }
  const last = periods[periods.length - 1];
  if (last.period === 'JANUARY' || last.period === 'FEBRUARY') {
    return `${last.label} Extension`;
  }
  if (periods.length > 1 && last.period === 'SEASON') {
    return `${last.label} Renewal`;
  }
  return last.label;
}

export interface OutwardRentSummaryMetrics {
  totalRent: number;
  totalBags: number;
  smallBags: number;
  bigBags: number;
  issuedCount: number;
  reversedCount: number;
}

/**
 * Classifies a delivery/bill record via contracts prefix SSOT first, preserving
 * intentional remarks-based compatibility for historical `del-` settlement rows.
 */
export function resolveDeliverySettlementKind(
  delivery: Pick<DeliveryChallan, 'id' | 'remarks'>,
): ChallanBillKind {
  const byId = classifyChallanBillKind(delivery.id);
  if (byId !== 'OUTWARD') return byId;
  const remarks = delivery.remarks;
  if (remarks?.startsWith('Repacking') || remarks?.includes('Repack Settlement')) return 'REPACK_LABOR';
  if (remarks?.includes('Old-Bags')) return 'REPACK_OLD_BAGS';
  if (remarks?.includes('Sorting & Repack') || remarks?.includes('Sorting Settlement')) return 'SORTING';
  if (remarks?.includes('Merge Settlement')) return 'MERGE';
  if (remarks?.includes('Transfer Settlement')) return 'TRANSFER';
  return 'OUTWARD';
}

export function isSettlementBill(delivery: Pick<DeliveryChallan, 'id' | 'remarks'>): boolean {
  return resolveDeliverySettlementKind(delivery) !== 'OUTWARD';
}

export function summarizeOutwardRent(deliveries: DeliveryChallan[]): OutwardRentSummaryMetrics {
  let totalRent = 0;
  let totalBags = 0;
  let smallBags = 0;
  let bigBags = 0;
  let issuedCount = 0;
  let reversedCount = 0;

  for (const d of deliveries) {
    if (isSettlementBill(d)) continue;
    if (d.status === 'ISSUED') {
      issuedCount += 1;
      totalRent += d.rentCharge ?? 0;
      totalBags += d.totalBags;
      smallBags += d.smallBags;
      bigBags += d.bigBags;
    } else if (d.status === 'REVERSED') {
      reversedCount += 1;
    }
  }

  return {
    totalRent: Number(totalRent.toFixed(2)),
    totalBags,
    smallBags,
    bigBags,
    issuedCount,
    reversedCount,
  };
}

export {
  parseMergedGrnNotes,
  type MergedGrnNote,
} from '../../grns/components/internalMovementNotes.helper';

export interface GatePassBillState {
  deliveryCharge: number;
  remainingDue: number;
  totalPaid: number;
  isSettled: boolean;
  isPartiallyPaid: boolean;
  isRepackingBill: boolean;
  isSettlementBill: boolean;
  billKind: ChallanBillKind;
  billLabel: string;
  dateLabel: string;
}

export function resolveGatePassBillState(
  account: Pick<RentSummaryDto, 'remainingBalance' | 'totalPaid'>,
  delivery: Pick<
    DeliveryChallan,
    'id' | 'date' | 'challanNumber' | 'gpNumber' | 'remarks' | 'rentCharge' | 'rentRemainingBalance' | 'rentTotalPaid' | 'rentPaymentStatus'
  >,
): GatePassBillState {
  const isGrnSettled = account.remainingBalance <= 0 && account.totalPaid > 0;
  const deliveryCharge = delivery.rentCharge ?? 0;
  const remainingDue = isGrnSettled ? 0 : (delivery.rentRemainingBalance ?? deliveryCharge);
  const totalPaid = isGrnSettled ? deliveryCharge : (delivery.rentTotalPaid ?? 0);
  const isZeroSettlement = deliveryCharge === 0 && remainingDue === 0 && (delivery.rentPaymentStatus === 'Settled' || isMovementSettlementBillId(delivery.id));
  const isSettled = remainingDue <= 0 && (totalPaid > 0 || isGrnSettled || isZeroSettlement);
  const isPartiallyPaid = !isSettled && totalPaid > 0;

  const billKind = resolveDeliverySettlementKind(delivery);
  const isRepackLegacyText = Boolean(delivery.remarks?.includes('Repack Settlement') || delivery.remarks?.includes('Sorting & Repack'));
  const isRepackingBill = billKind === 'REPACK_LABOR' && !isRepackLegacyText;

  const billLabel = isRepackingBill
    ? `Repacking · ${delivery.challanNumber}`
    : billKind === 'REPACK_OLD_BAGS'
      ? `Old-Bags Bill · ${delivery.challanNumber}`
      : billKind === 'SORTING'
        ? (delivery.remarks?.includes('Sorting & Repack') ? `Repack Settlement ${delivery.challanNumber}` : `Sorting Settlement · ${delivery.challanNumber}`)
        : billKind === 'TRANSFER'
          ? `Transfer Settlement ${delivery.challanNumber}`
          : billKind === 'MERGE'
            ? `Merge Settlement ${delivery.challanNumber}`
            : billKind === 'REPACK_LABOR'
              ? `Repack Settlement ${delivery.challanNumber}`
              : `Gate Pass ${delivery.challanNumber}${delivery.gpNumber ? ` (${delivery.gpNumber})` : ''}`;

  const dateLabel = new Date(delivery.date).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
  });

  return {
    deliveryCharge, remainingDue, totalPaid, isSettled, isPartiallyPaid,
    isRepackingBill, isSettlementBill: billKind !== 'OUTWARD', billKind, billLabel, dateLabel,
  };
}

/**
 * Finds payments linked directly to a delivery bill, falling back to unallocated lump-sum receipts.
 */
export function findLinkedGatePassPayments(
  payments: RentSummaryPayment[] | undefined,
  delivery: Pick<DeliveryChallan, 'id' | 'challanNumber' | 'gpNumber'>,
  totalPaid: number,
): RentSummaryPayment[] {
  const allPayments = payments ?? [];
  const direct = allPayments.filter(
    (p) =>
      p.deliveryId === delivery.id ||
      (p.challanNumber && p.challanNumber === delivery.challanNumber) ||
      (p.gpNumber && delivery.gpNumber && p.gpNumber === delivery.gpNumber),
  );
  if (direct.length > 0) return direct;
  if (totalPaid > 0) {
    return allPayments.filter((p) => !p.deliveryId && !p.challanNumber && !p.gpNumber);
  }
  return [];
}

/**
 * Computes the applied amount and whether a payment is a lump-sum receipt across bills.
 */
export function computeLinkedPaymentApplied(
  payment: Pick<RentSummaryPayment, 'deliveryId' | 'challanNumber' | 'gpNumber' | 'amountPaid'>,
  delivery: Pick<DeliveryChallan, 'id' | 'challanNumber' | 'gpNumber'>,
  totalPaid: number,
  deliveryCharge: number,
): { appliedAmount: number; isLumpSumReceipt: boolean } {
  const isDirectMatch =
    payment.deliveryId === delivery.id ||
    (Boolean(payment.challanNumber) && payment.challanNumber === delivery.challanNumber) ||
    (Boolean(payment.gpNumber) && Boolean(delivery.gpNumber) && payment.gpNumber === delivery.gpNumber);
  const appliedAmount = isDirectMatch ? payment.amountPaid : Math.min(totalPaid, deliveryCharge);
  return {
    appliedAmount,
    isLumpSumReceipt: !isDirectMatch && payment.amountPaid > appliedAmount,
  };
}

const CHALLAN_CELL_PREFIX: Record<Exclude<ChallanBillKind, 'OUTWARD'>, string> = {
  REPACK_OLD_BAGS: 'Old-Bags Bill',
  REPACK_LABOR: 'Repacking',
  SORTING: 'Sorting Settlement',
  MERGE: 'Merge Settlement',
  TRANSFER: 'Transfer Settlement',
};

export function formatRentRowChallanLabel(row: { deliveryId?: string | null; challanNumber?: string | null; gpNumber?: string | null }): string {
  const kind = classifyChallanBillKind(row.deliveryId);
  if (kind === 'OUTWARD') return `OutWard - ${row.challanNumber}${row.gpNumber ? ` (${row.gpNumber})` : ''}`;
  return `${CHALLAN_CELL_PREFIX[kind]} - ${row.challanNumber}`;
}

