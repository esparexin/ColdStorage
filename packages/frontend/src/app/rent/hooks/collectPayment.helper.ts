import type { DeliveryChallan, PaymentMode, RentSummaryDto } from '@cold-storage/contracts';

export interface CollectPaymentFormValues {
  amount: number | '';
  mode: PaymentMode;
  date: string;
  notes: string;
  upiReference: string;
}

/**
 * Derives the remaining pending balance after payment.
 * Clamps to 0 and formats accurately to 2 decimal places.
 */
export function calculatePendingAfterPayment(
  remainingBalance: number,
  collectAmount: number | '',
): number {
  if (remainingBalance <= 0) return 0;
  const entered = typeof collectAmount === 'number' ? collectAmount : 0;
  return Math.max(0, Number((remainingBalance - entered).toFixed(2)));
}

/**
 * Validates rent collection input:
 * - Amount must be non-negative number
 * - Amount cannot exceed outstanding remaining balance
 * - UPI payment mode requires transaction reference
 */
export function validateCollectPayment(
  collectAmount: number | '',
  remainingBalance: number,
  collectMode: PaymentMode,
  upiReference: string,
): string | null {
  if (typeof collectAmount !== 'number' || collectAmount < 0) {
    return 'Payment amount cannot be negative';
  }
  if (collectAmount > remainingBalance) {
    return `Amount (₹${collectAmount}) exceeds remaining balance of ₹${remainingBalance}`;
  }
  if (collectMode === 'UPI' && !upiReference.trim()) {
    return 'Please enter a UPI transaction reference or ID';
  }
  return null;
}

/**
 * Determines whether the payment collection form contains unsaved user input.
 */
export function isCollectPaymentFormDirty(
  current: CollectPaymentFormValues,
  initial: CollectPaymentFormValues,
): boolean {
  return (
    current.amount !== initial.amount ||
    current.mode !== initial.mode ||
    current.date !== initial.date ||
    current.notes.trim() !== '' ||
    current.upiReference.trim() !== ''
  );
}

/**
 * Calculates the consolidated grand total outstanding due across multiple delivery challans.
 */
export function calculateConsolidatedGrandTotal(deliveries: DeliveryChallan[]): number {
  const sum = deliveries.reduce((acc, d) => {
    if (d.status === 'REVERSED') return acc;
    return acc + (d.rentRemainingBalance ?? d.rentCharge ?? 0);
  }, 0);
  return Number(sum.toFixed(2));
}

/**
 * Resolves the remaining rent balance for an individual delivery challan.
 */
export function getDeliveryRemainingDue(delivery: DeliveryChallan): number {
  if (delivery.status === 'REVERSED') return 0;
  return Number((delivery.rentRemainingBalance ?? delivery.rentCharge ?? 0).toFixed(2));
}

/**
 * Resolves the target remaining balance for single-delivery, consolidated, or full-account collection.
 */
export function resolveTargetRemainingBalance(
  accountRemainingBalance: number,
  delivery?: DeliveryChallan | null,
  consolidatedTotal?: number,
): number {
  if (delivery) {
    return delivery.rentRemainingBalance ?? delivery.rentCharge ?? 0;
  }
  return consolidatedTotal ?? accountRemainingBalance;
}

/**
 * Builds the request payload for rent payment collection, combining UPI ref and free-text notes.
 */
export function buildCollectPaymentPayload(params: {
  grnId: string;
  delivery?: DeliveryChallan | null;
  isConsolidated?: boolean;
  amountPaid: number | '';
  paymentMode: PaymentMode;
  paymentDate: string;
  notes: string;
  upiReference: string;
}) {
  const trimmedNotes = params.notes.trim();
  const effectiveNotes =
    [
      params.paymentMode === 'UPI' ? `UPI Ref: ${params.upiReference.trim()}` : null,
      trimmedNotes || null,
    ]
      .filter(Boolean)
      .join(' - ') || undefined;

  return {
    grnId: params.grnId,
    deliveryId: params.delivery?.id ?? undefined,
    challanNumber: params.delivery?.challanNumber ?? undefined,
    ...(params.isConsolidated ? { isConsolidated: true } : {}),
    amountPaid: params.amountPaid,
    paymentMode: params.paymentMode,
    paymentDate: /^\d{4}-\d{2}-\d{2}$/.test(params.paymentDate.trim())
      ? new Date(`${params.paymentDate.trim()}T00:00:00+05:30`)
      : new Date(params.paymentDate),
    notes: effectiveNotes,
  };
}

/**
 * Filters non-reversed deliveries that still carry an unpaid rent balance.
 */
export function filterUnsettledDeliveries(deliveries: DeliveryChallan[]): DeliveryChallan[] {
  return deliveries.filter(
    (d) => d.status === 'ISSUED' && (d.rentRemainingBalance ?? d.rentCharge ?? 0) > 0,
  );
}

/**
 * Resolves the active delivery selected in CollectPaymentModal, falling back to initialDelivery.
 */
export function resolveActiveCollectDelivery(
  unsettledDeliveries: DeliveryChallan[],
  selectedDeliveryId: string,
  initialDelivery?: DeliveryChallan | null,
): DeliveryChallan | null {
  if (!selectedDeliveryId) return null;
  return unsettledDeliveries.find((d) => d.id === selectedDeliveryId) ?? initialDelivery ?? null;
}

/**
 * Formats the CollectPaymentModal title and subtitle based on single vs consolidated scope.
 */
export function formatCollectModalHeader(params: {
  account: Pick<RentSummaryDto, 'customerName' | 'grnNumber'>;
  activeDelivery: DeliveryChallan | null;
  isConsolidated: boolean;
  unsettledCount: number;
}): { title: string; subtitle: string } {
  const { account, activeDelivery, isConsolidated, unsettledCount } = params;
  const title = activeDelivery
    ? `Collect Rent · Challan ${activeDelivery.challanNumber}`
    : isConsolidated
      ? 'Consolidated Rent Settlement · Grand Total'
      : 'Collect Rent & Issue Cash Memo';

  const subtitle = isConsolidated
    ? `${account.customerName} · ${account.grnNumber} · ${unsettledCount} Pending Bills`
    : `${account.customerName} · ${account.grnNumber}${activeDelivery?.gpNumber ? ` · Gate Pass: ${activeDelivery.gpNumber}` : ''}`;

  return { title, subtitle };
}

// Retain only an opaque key and digest in this tab until the server acknowledges collection.
export async function pendingCollection(
  facilityId: string,
  payload: ReturnType<typeof buildCollectPaymentPayload>,
  memory: Map<string, string>,
) {
  const serialized = JSON.stringify([facilityId, payload]);
  const digest = crypto.subtle
    ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized))
    : null;
  const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  const slot = digest ? 'rent:pending:' + hex(new Uint8Array(digest)) : serialized;
  let key = memory.get(slot);
  try {
    if (digest) key ??= sessionStorage.getItem(slot) ?? undefined;
  } catch { /* Storage may be disabled. Keep retries stable in the open form. */ }
  key ??= hex(crypto.getRandomValues(new Uint8Array(16)));
  memory.set(slot, key);
  try {
    if (digest) sessionStorage.setItem(slot, key);
  } catch { /* The form still holds the pending key. */ }
  return {
    idempotencyKey: key,
    complete() {
      memory.delete(slot);
      try {
        if (digest && sessionStorage.getItem(slot) === key) sessionStorage.removeItem(slot);
      } catch { /* Do not report a committed payment as failed. */ }
    },
  };
}
