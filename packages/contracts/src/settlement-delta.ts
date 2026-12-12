import { isMergeBillId, isMovementSettlementBillId, isOutwardDeliveryBillId, isTransferBillId } from './challan-kind.js';

export interface IncrementalSettlementChallan {
  id?: string | null;
  challanNumber?: string | null;
  rentCharge?: number | null;
  date?: Date | string | null;
  createdAt?: Date | string | null;
}

export interface IncrementalSettlementPayment {
  amountPaid?: number | null;
  deliveryId?: string | null;
  challanNumber?: string | null;
  paymentDate?: Date | string | null;
  createdAt?: Date | string | null;
}

export interface IncrementalSettlementInput {
  totalObligation: number;
  priorChallans?: ReadonlyArray<IncrementalSettlementChallan>;
  payments?: ReadonlyArray<IncrementalSettlementPayment>;
}

function toTimestamp(raw?: Date | string | null): number | null {
  if (!raw) return null;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * Computes the net unbilled settlement challan delta so repeated Sorting,
 * Transfer, or Source Merge actions never re-bill obligations already
 * covered by prior ISSUED movement settlement bills (`del-rpk-`, `del-rpk-old-`,
 * `del-srt-`, `del-trf-`, `del-mrg-`) or non-overlapping earlier/outward payments.
 */
export function computeIncrementalSettlementBillAmount(input: IncrementalSettlementInput): number {
  const obligation = Math.max(0, Number(input.totalObligation) || 0);
  const payments = input.payments ?? [];
  const totalPaid = payments.reduce((sum, p) => sum + Math.max(0, Number(p.amountPaid ?? 0) || 0), 0);

  const movementChallans = (input.priorChallans ?? []).filter((c) => !c.id || isMovementSettlementBillId(c.id));
  if (movementChallans.length === 0) {
    return Math.max(0, Number((obligation - totalPaid).toFixed(2)));
  }

  const movementIds = new Set(movementChallans.map((c) => c.id).filter((id): id is string => Boolean(id)));
  const movementNumbers = new Set(movementChallans.map((c) => c.challanNumber).filter((n): n is string => Boolean(n)));

  let movementBilled = 0;
  let earliestCreated: number | null = null;
  let earliestDay: string | null = null;
  for (const c of movementChallans) {
    movementBilled += Math.max(0, Number(c.rentCharge ?? 0) || 0);
    const ts = toTimestamp(c.createdAt ?? c.date);
    if (ts != null && (earliestCreated == null || ts < earliestCreated)) earliestCreated = ts;
    if (c.date) {
      const day = new Date(c.date).toISOString().slice(0, 10);
      if (!earliestDay || day < earliestDay) earliestDay = day;
    }
  }

  let directToMovement = 0;
  let unlinkedOnOrAfterMovement = 0;
  for (const p of payments) {
    const amt = Number(p.amountPaid ?? 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const isDirectMovement =
      (p.deliveryId != null && movementIds.has(p.deliveryId)) ||
      (p.challanNumber != null && movementNumbers.has(p.challanNumber));
    if (isDirectMovement) {
      directToMovement += amt;
      continue;
    }
    if (p.deliveryId || p.challanNumber) continue;

    const pDay = p.paymentDate ? new Date(p.paymentDate).toISOString().slice(0, 10) : null;
    const pTs = toTimestamp(p.createdAt ?? p.paymentDate);
    const beforeDay = Boolean(pDay && earliestDay && pDay < earliestDay);
    const sameOrUnsetDay = !earliestDay || !pDay || pDay === earliestDay;
    const beforeCreated = sameOrUnsetDay && pTs != null && earliestCreated != null && pTs < earliestCreated;
    if (!beforeDay && !beforeCreated) {
      unlinkedOnOrAfterMovement += amt;
    }
  }

  const directAbsorbed = Math.min(movementBilled, directToMovement);
  const unlinkedAbsorbed = Math.min(Math.max(0, movementBilled - directAbsorbed), unlinkedOnOrAfterMovement);
  const nonMovementPaid = Math.max(0, Number((totalPaid - directAbsorbed - unlinkedAbsorbed).toFixed(2)));
  const alreadyCovered = movementBilled + nonMovementPaid;
  return Math.max(0, Number((obligation - alreadyCovered).toFixed(2)));
}

/**
 * After an internal movement the remaining stock's subscription is prospective.
 * Even a zero settlement is an issued record. Never infer another payable bill
 * from the difference between stored rent and the issued charges.
 */
export function resolveSettlementBillingBasis(
  bills: ReadonlyArray<{ deliveryId: string; rentCharge: number; movementId?: string | null }>,
  storedRent: number,
) {
  const movements = bills.filter(bill => isMovementSettlementBillId(bill.deliveryId));
  const hasLinkedMovement = movements.some(bill => bill.movementId);
  // Legacy mixed ledgers may contain independent historical storage obligations.
  // An unlinked movement on such a ledger does not prove those charges are prospective.
  if (hasLinkedMovement || (movements.length > 0 && movements.length === bills.length)) {
    const issuedLimit = Number(bills.reduce((sum, bill) => sum + bill.rentCharge, 0).toFixed(2));
    return { issuedLimit, remainingInwardRent: 0 };
  }
  const covered = bills
    .filter(b => isOutwardDeliveryBillId(b.deliveryId) || isTransferBillId(b.deliveryId) || isMergeBillId(b.deliveryId))
    .reduce((sum, bill) => sum + bill.rentCharge, 0);
  return { issuedLimit: null, remainingInwardRent: Math.max(0, Number((storedRent - covered).toFixed(2))) };
}
