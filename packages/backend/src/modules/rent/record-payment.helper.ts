import { createHash } from 'node:crypto';
import type { RecordRentPaymentInput } from '@cold-storage/contracts';
import type { ClientSession } from 'mongoose';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { RentPaymentModel, type RentPaymentDoc } from '../../database/models/rent-payment.model.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { calculateHamaliAmount, isMovementSettlementBillId, resolveSettlementBillingBasis } from '@cold-storage/contracts';
import { readLedgerNetDelivered } from '../inventory/ledger-balance.js';
import { computeRentBalance } from '../common/rent-balance.js';
import { rentExtensionRepository } from './rent-extension.repository.js';
import { rentRepository } from './rent.repository.js';

// The existing unique payment id makes the key atomic across GRNs in a facility.
export function paymentIdentity(facilityId: string, userId: string, input: RecordRentPaymentInput) {
  if (!input.idempotencyKey) return null;
  const hash = (fields: unknown[]) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
  return {
    id: 'rp-' + hash([facilityId, input.idempotencyKey]),
    requestHash: hash([userId, input.grnId, input.deliveryId, input.challanNumber,
      input.amountPaid, input.paymentMode, input.paymentDate, input.notes?.trim() || null]),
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
): Promise<{
  totalDue: number;
  totalPaidBefore: number;
  remainingBalance: number;
  targetedDeliveryDoc: DeliveryChallanDoc | null;
  deliveryRemaining: number | null;
}> {
  const { totalDue, totalPaidBefore, remainingBalance, held } =
    await resolveLockedGrnObligationForPayment(facilityId, grn, session, deliveryId);
  if (!deliveryId) {
    return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc: null, deliveryRemaining: null };
  }
  const targetedDeliveryDoc = await DeliveryChallanModel.findOne(
    { id: toEqId(deliveryId), facilityId: toEqId(facilityId), grnId: grn.id, status: 'ISSUED' },
    null,
    { session },
  );
  if (!targetedDeliveryDoc) {
    throw new Error(`Delivery challan '${deliveryId}' not found for GRN '${grn.grnNumber}'`);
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
