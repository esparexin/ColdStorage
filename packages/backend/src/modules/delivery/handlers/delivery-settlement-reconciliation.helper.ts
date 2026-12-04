/**
 * Delivery settlement reconciliation helper.
 * Reconciles outward delivery challans against rent payments recorded for a GRN.
 *
 * Business Rules:
 * 1. Direct payments with matching deliveryId, challanNumber, or gpNumber are allocated
 *    directly to that specific delivery.
 * 2. Unlinked / general GRN payments (e.g. collected at the GRN level without deliveryId)
 *    are allocated FIFO across outward deliveries in chronological order.
 * 3. Any surplus from an overpaid delivery rolls over into the unallocated pool.
 * 4. If the GRN's overall remaining balance is 0 or all obligations are paid,
 *    every delivery is marked 'Settled'.
 */

import { isRepackLaborBillId } from '@cold-storage/contracts';
import {
  buildChallanLookups,
  compareChallanOrder,
  matchPaymentChallanId,
  resolveCreditedChallansForPayment,
  type CreditedChallanResult,
  type ReconcilableChallan,
  type ReconcilablePayment,
} from './delivery-payment-attribution.helper.js';

export type { CreditedChallanResult, ReconcilableChallan, ReconcilablePayment };
export { resolveCreditedChallansForPayment };

export interface ReconciledDeliveryPayment {
  rentTotalPaid: number;
  rentRemainingBalance: number;
  rentPaymentStatus: 'Settled' | 'Not Settled';
}

export function reconcileDeliveriesWithPayments(
  challans: ReconcilableChallan[],
  payments: ReconcilablePayment[],
  options?: { priorNonChallanObligation?: number },
): Map<string, ReconciledDeliveryPayment> {
  const result = new Map<string, ReconciledDeliveryPayment>();
  if (challans.length === 0) return result;

  // 1. Sort non-repacking challans first, then repacking bills, chronologically within each group
  const sortedChallans = [...challans].sort(compareChallanOrder);

  // 2. Build lookup maps for fast matching
  const lookups = buildChallanLookups(sortedChallans);

  // 3. Match payments: direct vs unallocated
  const directPaidMap = new Map<string, number>();
  let unallocatedTotal = 0;

  for (const p of payments) {
    const amount = Number(p.amountPaid) || 0;
    if (amount <= 0) continue;

    const matchedChallanId = matchPaymentChallanId(p, lookups);
    if (matchedChallanId) {
      directPaidMap.set(matchedChallanId, (directPaidMap.get(matchedChallanId) ?? 0) + amount);
    } else {
      unallocatedTotal += amount;
    }
  }

  // 4. Distribute payments across challans in FIFO order
  let priorRemaining = Math.max(0, Number(options?.priorNonChallanObligation ?? 0));
  for (const c of sortedChallans) {
    const charge = Math.max(0, Number(c.rentCharge ?? 0));
    const directPaid = directPaidMap.get(c.id) ?? 0;

    let paid = Math.min(charge, directPaid);
    const excessDirect = Math.max(0, directPaid - charge);
    unallocatedTotal += excessDirect;

    if (isRepackLaborBillId(c.id) && priorRemaining > 0) {
      const absorbed = Math.min(priorRemaining, unallocatedTotal);
      unallocatedTotal = Number((unallocatedTotal - absorbed).toFixed(2));
      priorRemaining = Number((priorRemaining - absorbed).toFixed(2));
    }

    let need = Math.max(0, Number((charge - paid).toFixed(2)));
    if (need > 0 && unallocatedTotal > 0) {
      const fromUnallocated = Math.min(need, unallocatedTotal);
      paid = Number((paid + fromUnallocated).toFixed(2));
      unallocatedTotal = Number((unallocatedTotal - fromUnallocated).toFixed(2));
      need = Math.max(0, Number((charge - paid).toFixed(2)));
    }

    const remaining = need;
    const status: 'Settled' | 'Not Settled' =
      charge > 0 && remaining === 0
        ? 'Settled'
        : charge === 0
          ? 'Settled'
          : 'Not Settled';

    result.set(c.id, {
      rentTotalPaid: Number(paid.toFixed(2)),
      rentRemainingBalance: remaining,
      rentPaymentStatus: status,
    });
  }

  return result;
}


