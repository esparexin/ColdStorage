import { createHash } from 'node:crypto';
import { calculateHamaliAmount, isMovementSettlementBillId, isOutwardDeliveryBillId, resolveSettlementBillingBasis, type RecordRentPaymentInput } from '@cold-storage/contracts';
import type { ClientSession } from 'mongoose';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { RentPaymentModel, type RentPaymentDoc } from '../../database/models/rent-payment.model.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { reconcileDeliveriesWithPayments, resolveCreditedChallansForPayment } from '../delivery/handlers/delivery-settlement-reconciliation.helper.js';
import { readLedgerNetDelivered } from '../inventory/ledger-balance.js';
import { computeRentBalance } from '../common/rent-balance.js';
import { rentExtensionRepository } from './rent-extension.repository.js';
import { rentRepository } from './rent.repository.js';

// The existing unique payment id makes the key atomic across GRNs in a facility.
export function paymentIdentity(
  facilityId: string, userId: string, input: RecordRentPaymentInput & { isConsolidated?: boolean },
) {
  if (!input.idempotencyKey) return null;
  const hash = (fields: unknown[]) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  return {
    id: 'rp-' + hash([facilityId, input.idempotencyKey]),
    requestHash: hash([userId, input.grnId, input.deliveryId, input.challanNumber,
      input.amountPaid, input.paymentMode, input.paymentDate, input.notes?.trim() || null,
      ...(input.isConsolidated ? [true] : [])]),
  };
}

export async function findPaymentReplay(
  facilityId: string, identity: NonNullable<ReturnType<typeof paymentIdentity>>, session?: ClientSession,
) {
  const payment = await RentPaymentModel.findOne({ facilityId, id: identity.id }, null, { session }).lean<RentPaymentDoc>().exec();
  if (payment && payment.requestHash !== identity.requestHash) {
    throw new Error('PAYMENT_KEY_CONFLICT: This key was already used for another payment request.');
  }
  return payment;
}

// A historical bill stays on the ledger. Only its released portion can be collected.
// Never infer release from a movement adjustment or allocate ambiguous bills across lots.
async function heldHistoricalAmounts(facilityId: string, grnId: string, session: ClientSession) {
  const bills = await DeliveryChallanModel.find({
    facilityId, grnId, status: 'ISSUED', billedHamaliAmount: { $gt: 0 },
    billScope: { $in: ['MOVEMENT_SETTLEMENT', 'REPACK_NEW_BAGS'] },
  }, null, { session }).lean();
  const held = new Map<string, number>();
  if (!bills.length) return held;
  const ledger = await readLedgerNetDelivered(facilityId, grnId, session);
  for (const bill of bills) {
    const passes = ledger.total && bills.length === 1 ? await DeliveryChallanModel.find({
      facilityId, grnId, status: 'ISSUED', billScope: 'OUTWARD', gpNumber: { $gt: '' },
      movementId: bill.movementId ?? null, date: { $gte: bill.date }, billedHamaliAmount: 0,
    }, { smallBags: 1, bigBags: 1 }, { session }).lean() : [];
    const bags = Math.min(ledger.total, passes.reduce((n, pass) => n + pass.smallBags + pass.bigBags, 0));
    const released = calculateHamaliAmount(bags, bill.billedHamaliRate ?? 0);
    const payments = await RentPaymentModel.find({ facilityId, grnId, deliveryId: bill.id }, { amountPaid: 1 }, { session }).lean();
    const paid = payments.reduce((n, payment) => n + payment.amountPaid, 0);
    const outstanding = (bill.rentCharge ?? 0) - paid;
    held.set(bill.id, Math.max(0, Math.min(outstanding, (bill.billedHamaliAmount ?? 0) - released)));
  }
  return held;
}

/** Authoritative ledger aggregation inside the record-payment transaction session. */
export async function resolveLockedGrnObligationForPayment(
  facilityId: string,
  grn: GrnDoc,
  session: ClientSession,
  deliveryId?: string | null,
): Promise<{ totalDue: number; totalPaidBefore: number; remainingBalance: number; held: Map<string, number> }> {
  const totalPaidBefore = await rentRepository.getTotalPaidForGrn(facilityId, grn.id, session);
  const outwardInfo = await rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session);
  const totalDue = await rentExtensionRepository.resolveTotalDue(
    facilityId,
    {
      id: grn.id,
      rentAmount: grn.rentAmount,
      rentType: grn.rentType,
      outwardRentCharges: outwardInfo.total, outwardHamali: outwardInfo.outwardHamali, settlementHamali: outwardInfo.settlementHamali,
      transferCharges: outwardInfo.transferTotal,
      sortCharges: outwardInfo.sortTotal,
      mergeCharges: outwardInfo.mergeTotal,
      repackCharges: outwardInfo.repackTotal,
    },
    session,
  );
  // Only restrict collection. Closing stock and historical ledger totals still use the full obligation.
  let collectible = totalDue;
  if (!deliveryId || isMovementSettlementBillId(deliveryId)) {
    const grouped = await rentRepository.findIssuedChallansByGrnIdsGrouped(facilityId, [grn.id], session);
    const bills = (grouped.get(grn.id) ?? []).map(c => ({ deliveryId: c.id, movementId: c.movementId, rentCharge: c.rentCharge ?? 0 }));
    const { issuedLimit } = resolveSettlementBillingBasis(bills, grn.rentAmount);
    if (issuedLimit !== null) collectible = Math.min(totalDue, issuedLimit);
  }
  const balanceBefore = computeRentBalance(collectible, totalPaidBefore);
  const held = outwardInfo.settlementHamali || outwardInfo.repackTotal
    ? await heldHistoricalAmounts(facilityId, grn.id, session) : new Map<string, number>();
  const deferred = [...held.values()].reduce((sum, amount) => sum + amount, 0);
  const remainingBalance = Math.max(0, Number((balanceBefore.remainingBalance - deferred).toFixed(2)));
  return { totalDue, totalPaidBefore, remainingBalance, held };
}

/** Loads locked GRN obligation and optional targeted delivery remaining balance in the session. */
export async function loadPaymentObligationAndDelivery(
  facilityId: string,
  grn: GrnDoc,
  deliveryId: string | null | undefined,
  session: ClientSession,
  consolidatedPayment?: Pick<RecordRentPaymentInput, 'amountPaid' | 'paymentDate'> & { id: string },
): Promise<{
  totalDue: number;
  totalPaidBefore: number;
  remainingBalance: number;
  targetedDeliveryDoc: DeliveryChallanDoc | null;
  deliveryRemaining: number | null;
}> {
  const { totalDue, totalPaidBefore, remainingBalance, held } =
    await resolveLockedGrnObligationForPayment(facilityId, grn, session, deliveryId);
  if (!deliveryId && !consolidatedPayment) {
    return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc: null, deliveryRemaining: null };
  }
  const targetedDeliveryDoc = deliveryId ? await DeliveryChallanModel.findOne(
    { id: toEqId(deliveryId), facilityId: toEqId(facilityId), grnId: grn.id, status: 'ISSUED' },
    null,
    { session },
  ) : null;
  if (deliveryId && !targetedDeliveryDoc) {
    throw new Error(`Delivery challan '${deliveryId}' not found for GRN '${grn.grnNumber}'`);
  }
  if (consolidatedPayment || (targetedDeliveryDoc && isOutwardDeliveryBillId(targetedDeliveryDoc.id))) {
    const challans = (await rentRepository.findIssuedChallansByGrnIdsGrouped(facilityId, [grn.id], session)).get(grn.id) ?? [];
    const payments = await rentRepository.findPaymentsByGrnId(facilityId, grn.id, session);
    const options = { priorNonChallanObligation: grn.rentAmount };
    const reconciliation = reconcileDeliveriesWithPayments(challans, payments, options);

    if (consolidatedPayment) {
      const pending = challans.filter(({ id }) =>
        isOutwardDeliveryBillId(id) && (reconciliation.get(id)?.rentRemainingBalance ?? 0) > 0,
      );
      const expected = pending.reduce((sum, { id }) => sum + (reconciliation.get(id)?.rentRemainingBalance ?? 0), 0);
      if (pending.length < 2 || consolidatedPayment.amountPaid !== Number(expected.toFixed(2))) {
        throw new Error('Validation failed');
      }
      const paymentsAfter = [...payments, { ...consolidatedPayment, createdAt: new Date() }];
      const credited = resolveCreditedChallansForPayment(consolidatedPayment.id, challans, paymentsAfter, options);
      const settled = reconcileDeliveriesWithPayments(challans, paymentsAfter, options);
      if (credited.length !== pending.length || !pending.every(({ id }) =>
        settled.get(id)?.rentRemainingBalance === 0 &&
        credited.some((bill) => bill.id === id && bill.amountCredited === reconciliation.get(id)?.rentRemainingBalance),
      )) {
        throw new Error('Validation failed');
      }
    }
    const deliveryRemaining = deliveryId ? reconciliation.get(deliveryId)?.rentRemainingBalance ?? null : null;
    return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc, deliveryRemaining };
  }
  if (!targetedDeliveryDoc) {
    return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc: null, deliveryRemaining: null };
  }
  const deliveryPaidDocs = await RentPaymentModel.find(
    { facilityId, deliveryId: targetedDeliveryDoc.id },
    null,
    { session },
  ).lean();
  const deliveryPaidBefore = deliveryPaidDocs.reduce((sum, p) => sum + p.amountPaid, 0);
  const deliveryRentCharge = targetedDeliveryDoc.rentCharge ?? 0;
  const deliveryRemaining = Math.max(0, Number((deliveryRentCharge - deliveryPaidBefore - (held.get(targetedDeliveryDoc.id) ?? 0)).toFixed(2)));
  return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc, deliveryRemaining };
}
