import {
  isOldBagsBillId,
  isRepackLaborBillId,
  isTransferBillId,
  type Grn,
  type InternalMovementRecord,
  type RentPayment,
  type RentSummaryDto,
} from '@cold-storage/contracts';

/**
 * Helper utilities for TransferStep4Success screen.
 */

type DeliveryBillItem = NonNullable<RentSummaryDto['deliveryBills']>[number];

export const TRANSFER_ROW_TONE_COLOR = {
  warning: 'var(--color-warning-text)',
  success: 'var(--color-success-text)',
  muted: 'var(--color-text-secondary)',
} as const;

/** Shared bill extractor separating Bill 1 (`del-rpk-old-`) and Bill 2 (`del-rpk-`). */
export function findRepackBillPair(summary?: RentSummaryDto | null): {
  oldBagsBill?: DeliveryBillItem;
  repackBill?: DeliveryBillItem;
} {
  const bills = summary?.deliveryBills ?? [];
  return {
    oldBagsBill: bills.find((b) => b.billScope === 'PRIOR_STOCK' || isOldBagsBillId(b.deliveryId)),
    repackBill: bills.find((b) => isRepackLaborBillId(b.deliveryId)),
  };
}

export interface TransferSuccessFinancials {
  hasAuthoritativeSnapshot: boolean;
  /** Authoritative persisted total obligation (`movement.financialSnapshot.rentAmount`). */
  settlementTotal: number | null;
  totalPaid: number | null;
  remainingBalance: number | null;
  paymentStatus: string | null;
  /** Persisted Net Storage Rent (`grn.rentAmount`), if recorded. */
  netStorageRent: number | null;
  /** Persisted Inward Hamali (`grn.hamaliAmount`), if recorded. */
  inwardHamali: number | null;
}

function finiteNonNegative(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : null;
}

/** Resolves persisted settlement totals and component breakdown without recalculating dues in the frontend. */
export function resolveTransferSuccessFinancials(
  movement: Partial<InternalMovementRecord> | null | undefined,
  grn: Partial<Grn> | null | undefined,
): TransferSuccessFinancials {
  const snapshot = movement?.financialSnapshot;
  const settlementTotal = finiteNonNegative(snapshot?.rentAmount);
  if (settlementTotal === null) {
    return {
      hasAuthoritativeSnapshot: false,
      settlementTotal: null,
      totalPaid: null,
      remainingBalance: null,
      paymentStatus: null,
      netStorageRent: null,
      inwardHamali: null,
    };
  }
  return {
    hasAuthoritativeSnapshot: true,
    settlementTotal,
    totalPaid: finiteNonNegative(snapshot?.totalPaid) ?? 0,
    remainingBalance: finiteNonNegative(snapshot?.remainingBalance),
    paymentStatus: typeof snapshot?.paymentStatus === 'string' && snapshot.paymentStatus ? snapshot.paymentStatus : null,
    netStorageRent: finiteNonNegative(grn?.rentAmount),
    inwardHamali: finiteNonNegative(grn?.hamaliAmount),
  };
}

/** Formats concise payment status detail paired with the authoritative settlement total. */
export function formatTransferSettlementStatus(financials: TransferSuccessFinancials): string | null {
  if (!financials.hasAuthoritativeSnapshot) return null;
  const paid = financials.totalPaid ?? 0;
  const remaining = financials.remainingBalance ?? 0;
  if (remaining <= 0) {
    return paid > 0 ? `Settled — Paid: ₹${paid.toLocaleString('en-IN')}` : 'Settled';
  }
  if (paid > 0) {
    return `Paid: ₹${paid.toLocaleString('en-IN')} · Due: ₹${remaining.toLocaleString('en-IN')}`;
  }
  return `Balance Due: ₹${remaining.toLocaleString('en-IN')}`;
}

export interface TransferFinancialRow {
  label: string;
  value: string;
  tone?: 'warning' | 'success' | 'muted';
  emphasize?: boolean;
}

/** Builds persisted financial display rows for TransferStep4Success from movement snapshot and GRN fields. */
export function buildTransferSettlementRows(
  financials: TransferSuccessFinancials,
  challanNumber?: string | null,
): TransferFinancialRow[] {
  if (!financials.hasAuthoritativeSnapshot || financials.settlementTotal === null) {
    return [{ label: 'Transfer Settlement Total:', value: 'Unavailable (Legacy snapshot)', tone: 'muted' }];
  }
  const rows: TransferFinancialRow[] = [];
  if (financials.netStorageRent !== null) {
    rows.push({ label: 'Net Storage Rent:', value: `₹${financials.netStorageRent.toLocaleString('en-IN')}` });
  }
  if (financials.inwardHamali !== null && financials.inwardHamali > 0) {
    rows.push({ label: 'Inward Hamali:', value: `₹${financials.inwardHamali.toLocaleString('en-IN')}` });
  }
  const challanSuffix = challanNumber && financials.settlementTotal > 0 ? ` (#${challanNumber})` : '';
  const statusNote = formatTransferSettlementStatus(financials);
  const totalStr = `₹${financials.settlementTotal.toLocaleString('en-IN')}`;
  rows.push({
    label: `Transfer Settlement Total${challanSuffix}:`,
    value: statusNote ? `${totalStr} (${statusNote})` : totalStr,
    tone: (financials.remainingBalance ?? 0) > 0 ? 'warning' : 'success',
    emphasize: true,
  });
  return rows;
}

/**
 * Resolves the transfer settlement challan number ONLY when an authoritative
 * transaction-linked payment record confirms the new `del-trf-` challan.
 * Never infers a challan from GRN summary history, dates, or amounts so stale
 * historical or same-day challan references are never displayed on transfer success.
 */
export function resolveAuthoritativeTransferChallan(
  financials: TransferSuccessFinancials,
  payment?: Partial<RentPayment> | null,
): string | null {
  if (!financials.hasAuthoritativeSnapshot || !financials.settlementTotal || financials.settlementTotal <= 0) {
    return null;
  }
  if (
    typeof payment?.challanNumber === 'string' &&
    payment.challanNumber.trim() !== '' &&
    typeof payment.deliveryId === 'string' &&
    isTransferBillId(payment.deliveryId)
  ) {
    return payment.challanNumber;
  }
  return null;
}

export function resolveTransferDocumentUrl(facilityId: string, movementId: string): string {
  return `/api/facilities/${encodeURIComponent(facilityId)}/documents/transfer-deed/${encodeURIComponent(movementId)}`;
}

export function formatTransferStockSummary(
  totalBags: number,
  resultingBagType?: string | null,
  grnBagType?: string | null,
): string {
  const type = resultingBagType || grnBagType || 'S/B';
  return `${totalBags.toLocaleString('en-IN')} bags (${type})`;
}
