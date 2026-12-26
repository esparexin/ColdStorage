import { isSeparateRentBill } from '@cold-storage/contracts';

export interface ReconcilableChallan {
  billScope?: string | null;
  id: string;
  challanNumber?: string | null;
  gpNumber?: string | null;
  rentCharge?: number | null;
  date: Date | string;
  createdAt?: Date | string | null;
}

export interface ReconcilablePayment {
  id?: string;
  deliveryId?: string | null;
  challanNumber?: string | null;
  gpNumber?: string | null;
  amountPaid: number;
  paymentDate?: Date | string | null;
  createdAt?: Date | string | null;
}

export interface CreditedChallanResult {
  id: string;
  challanNumber?: string | null;
  gpNumber?: string | null;
  date: Date | string;
  rentCharge: number;
  amountCredited: number;
}

export function compareChallanOrder(a: ReconcilableChallan, b: ReconcilableChallan): number {
  const repackA = isSeparateRentBill(a) ? 1 : 0;
  const repackB = isSeparateRentBill(b) ? 1 : 0;
  if (repackA !== repackB) return repackA - repackB;
  const timeA = new Date(a.date).getTime();
  const timeB = new Date(b.date).getTime();
  if (timeA !== timeB) return timeA - timeB;
  return new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime();
}

export function buildChallanLookups(sortedChallans: ReconcilableChallan[]) {
  const challanById = new Map<string, ReconcilableChallan>();
  const challanByNumber = new Map<string, ReconcilableChallan>();
  const challanByGp = new Map<string, ReconcilableChallan>();

  for (const c of sortedChallans) {
    challanById.set(c.id, c);
    if (c.challanNumber) challanByNumber.set(c.challanNumber, c);
    if (c.gpNumber) challanByGp.set(c.gpNumber, c);
  }
  return { challanById, challanByNumber, challanByGp };
}

export function matchPaymentChallanId(
  payment: Pick<ReconcilablePayment, 'deliveryId' | 'challanNumber' | 'gpNumber'>,
  lookups: ReturnType<typeof buildChallanLookups>,
): string | null {
  if (payment.deliveryId && lookups.challanById.has(payment.deliveryId)) {
    return payment.deliveryId;
  }
  if (payment.challanNumber && lookups.challanByNumber.has(payment.challanNumber)) {
    return lookups.challanByNumber.get(payment.challanNumber)!.id;
  }
  if (payment.gpNumber && lookups.challanByGp.has(payment.gpNumber)) {
    return lookups.challanByGp.get(payment.gpNumber)!.id;
  }
  return null;
}

/**
 * Resolves the exact subset of delivery challans credited by a specific payment transaction.
 * Follows deterministic chronological FIFO attribution so receipts identify the exact challans funded.
 */
export function resolveCreditedChallansForPayment(
  targetPaymentId: string,
  challans: ReconcilableChallan[],
  payments: ReconcilablePayment[],
  options?: { priorNonChallanObligation?: number },
): CreditedChallanResult[] {
  if (challans.length === 0 || payments.length === 0) return [];

  const sortedChallans = [...challans].sort(compareChallanOrder);
  const lookups = buildChallanLookups(sortedChallans);
  const remainingNeedMap = new Map<string, number>();

  for (const c of sortedChallans) {
    remainingNeedMap.set(c.id, Math.max(0, Number(c.rentCharge ?? 0)));
  }

  const sortedPayments = [...payments].sort((a, b) => {
    const timeA = new Date(a.paymentDate ?? 0).getTime();
    const timeB = new Date(b.paymentDate ?? 0).getTime();
    if (timeA !== timeB) return timeA - timeB;
    return new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime();
  });

  const creditedMap = new Map<string, number>();
  let priorRemaining = Math.max(0, Number(options?.priorNonChallanObligation ?? 0));

  for (const p of sortedPayments) {
    const amount = Number(p.amountPaid) || 0;
    if (amount <= 0) continue;
    const isTarget = p.id === targetPaymentId;
    const matchedId = matchPaymentChallanId(p, lookups);

    let pool = amount;
    if (matchedId) {
      const need = remainingNeedMap.get(matchedId) ?? 0;
      const credit = Math.min(need, amount);
      remainingNeedMap.set(matchedId, Number((need - credit).toFixed(2)));
      if (isTarget && credit > 0) creditedMap.set(matchedId, (creditedMap.get(matchedId) ?? 0) + credit);
      pool = Number((amount - credit).toFixed(2));
    }

    if (pool > 0) {
      for (const c of sortedChallans) {
        if (pool <= 0) break;
        if (isSeparateRentBill(c) && priorRemaining > 0) {
          const absorbed = Math.min(priorRemaining, pool);
          pool = Number((pool - absorbed).toFixed(2));
          priorRemaining = Number((priorRemaining - absorbed).toFixed(2));
          if (pool <= 0) break;
        }
        const rem = remainingNeedMap.get(c.id) ?? 0;
        if (rem <= 0) continue;
        const roll = Math.min(rem, pool);
        remainingNeedMap.set(c.id, Number((rem - roll).toFixed(2)));
        pool = Number((pool - roll).toFixed(2));
        if (isTarget && roll > 0) creditedMap.set(c.id, (creditedMap.get(c.id) ?? 0) + roll);
      }
    }
  }

  const results: CreditedChallanResult[] = [];
  for (const c of sortedChallans) {
    const credited = creditedMap.get(c.id) ?? 0;
    if (credited > 0) {
      results.push({
        id: c.id, challanNumber: c.challanNumber, gpNumber: c.gpNumber,
        date: c.date, rentCharge: Number(c.rentCharge ?? 0),
        amountCredited: Number(credited.toFixed(2)),
      });
    }
  }
  return results;
}
