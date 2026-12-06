import type { RentDeliveryBill } from '@cold-storage/contracts';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';
import type { RentPaymentDoc } from '../../database/models/rent-payment.model.js';
import { reconcileDeliveriesWithPayments } from '../delivery/handlers/delivery-settlement-reconciliation.helper.js';

/** Pure per-delivery RentDeliveryBill reconciliation from already-fetched grouped challans. */
export function deriveDeliveryBillsFromChallans(
  grnIds: string[],
  challansByGrn: Map<string, DeliveryChallanDoc[]>,
  paymentsByGrn: Map<string, RentPaymentDoc[]>,
  priorObligationsByGrn?: Map<string, number>,
): Map<string, RentDeliveryBill[]> {
  const result = new Map<string, RentDeliveryBill[]>();

  for (const grnId of grnIds) {
    const grnChallans = challansByGrn.get(grnId) ?? [];
    if (grnChallans.length === 0) continue;

    const grnPayments = paymentsByGrn.get(grnId) ?? [];
    const reconciliationMap = reconcileDeliveriesWithPayments(grnChallans, grnPayments, {
      priorNonChallanObligation: priorObligationsByGrn?.get(grnId) ?? 0,
    });

    const bills: RentDeliveryBill[] = grnChallans.map((c) => {
      const recon = reconciliationMap.get(c.id);
      const charge = c.rentCharge ?? 0;
      const delPaid = recon?.rentTotalPaid ?? 0;
      const remaining = recon?.rentRemainingBalance ?? charge;
      const status: 'Settled' | 'Not Settled' =
        recon?.rentPaymentStatus ?? (charge > 0 && remaining === 0 ? 'Settled' : 'Not Settled');

      return {
        deliveryId: c.id,
        challanNumber: c.challanNumber,
        gpNumber: c.gpNumber ?? null,
        date: c.date,
        totalBags: (c.smallBags ?? 0) + (c.bigBags ?? 0),
        smallBags: c.smallBags ?? 0,
        bigBags: c.bigBags ?? 0,
        rentCharge: charge,
        rentTotalPaid: delPaid,
        rentRemainingBalance: remaining,
        rentPaymentStatus: status,
        movementId: c.movementId ?? null,
        billScope: c.billScope ?? null,
        hamaliGenerationMode: c.hamaliGenerationMode ?? null,
        billedHamaliRate: c.billedHamaliRate ?? null,
        billedHamaliBags: c.billedHamaliBags ?? null,
        billedHamaliAmount: c.billedHamaliAmount ?? null,
      };
    });

    result.set(grnId, bills);
  }

  return result;
}

/**
 * Resolves issued delivery challans for a set of GRNs and computes per-delivery
 * rent charges, payments, and balances into canonical RentDeliveryBill items.
 */
export async function findDeliveryBillsForGrns(
  facilityId: string,
  grnIds: string[],
  paymentsByGrn: Map<string, RentPaymentDoc[]>,
  priorObligationsByGrn?: Map<string, number>,
): Promise<Map<string, RentDeliveryBill[]>> {
  const challans = await DeliveryChallanModel.find(
    { facilityId, status: 'ISSUED', grnId: { $in: grnIds } },
    null,
    { lean: true },
  )
    .sort({ date: 1, createdAt: 1 })
    .lean<DeliveryChallanDoc[]>()
    .exec();

  const challansByGrn = new Map<string, DeliveryChallanDoc[]>();
  for (const c of challans) {
    const list = challansByGrn.get(c.grnId);
    if (list) list.push(c);
    else challansByGrn.set(c.grnId, [c]);
  }
  return deriveDeliveryBillsFromChallans(grnIds, challansByGrn, paymentsByGrn, priorObligationsByGrn);
}
