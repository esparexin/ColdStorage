import type { ClientSession } from 'mongoose';
import { isOutwardDeliveryBillId, type RecordRentPaymentInput } from '@cold-storage/contracts';
import { CommodityModel } from '../../database/models/commodity.model.js';
import type { DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { computeFirstSeasonHamali } from '../common/hamali-resolution.js';
import { computeRentBalance } from '../common/rent-balance.js';
import { reconcileDeliveriesWithPayments, resolveCreditedChallansForPayment } from '../delivery/handlers/delivery-settlement-reconciliation.helper.js';
import { rentExtensionRepository } from './rent-extension.repository.js';
import { rentRepository } from './rent.repository.js';

/** Authoritative ledger aggregation inside the record-payment transaction session. */
export async function resolveLockedGrnObligationForPayment(
  facilityId: string,
  grn: GrnDoc,
  session: ClientSession,
): Promise<{ totalDue: number; totalPaidBefore: number; remainingBalance: number; hamaliShare: number }> {
  const totalPaidBefore = await rentRepository.getTotalPaidForGrn(facilityId, grn.id, session);
  const outwardInfo = await rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session);
  const commodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
  const hamaliShare =
    grn.rentAmount > 0
      ? computeFirstSeasonHamali(grn.bags, commodity, grn.hamaliRate, grn.hamaliAmount)
      : 0;
  const totalDue = await rentExtensionRepository.resolveTotalDue(
    facilityId,
    {
      id: grn.id,
      rentAmount: grn.rentAmount,
      rentType: grn.rentType,
      outwardRentCharges: outwardInfo.total,
      transferCharges: outwardInfo.transferTotal,
      sortCharges: outwardInfo.sortTotal,
      mergeCharges: outwardInfo.mergeTotal,
      repackCharges: outwardInfo.repackTotal,
      hamaliShare,
    },
    session,
  );
  const balanceBefore = computeRentBalance(totalDue, totalPaidBefore);
  return { totalDue, totalPaidBefore, remainingBalance: balanceBefore.remainingBalance, hamaliShare };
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
  const { totalDue, totalPaidBefore, remainingBalance, hamaliShare } =
    await resolveLockedGrnObligationForPayment(facilityId, grn, session);
  if (!deliveryId && !consolidatedPayment) {
    return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc: null, deliveryRemaining: null };
  }
  const challansByGrn = await rentRepository.findIssuedChallansByGrnIdsGrouped(facilityId, [grn.id], session);
  const challans = challansByGrn.get(grn.id) ?? [];
  const targetedDeliveryDoc = challans.find((challan) => challan.id === deliveryId);
  if (deliveryId && !targetedDeliveryDoc) {
    throw new Error(`Delivery challan '${deliveryId}' not found for GRN '${grn.grnNumber}'`);
  }
  const payments = await rentRepository.findPaymentsByGrnId(facilityId, grn.id, session);
  const priorNonChallanObligation = grn.rentAmount > 0 ? grn.rentAmount + hamaliShare : 0;
  const reconciliation = reconcileDeliveriesWithPayments(challans, payments, { priorNonChallanObligation });
  if (consolidatedPayment) {
    const pendingOutward = challans.filter((challan) =>
      isOutwardDeliveryBillId(challan.id) && (reconciliation.get(challan.id)?.rentRemainingBalance ?? 0) > 0,
    );
    const expectedAmount = pendingOutward.reduce(
      (total, challan) => total + (reconciliation.get(challan.id)?.rentRemainingBalance ?? 0), 0,
    );
    if (pendingOutward.length < 2 || consolidatedPayment.amountPaid !== Number(expectedAmount.toFixed(2))) {
      throw new Error('Validation failed');
    }
    const paymentsAfter = [...payments, { ...consolidatedPayment, createdAt: new Date() }];
    const credited = resolveCreditedChallansForPayment(
      consolidatedPayment.id, challans, paymentsAfter, { priorNonChallanObligation },
    );
    const settled = reconcileDeliveriesWithPayments(challans, paymentsAfter, { priorNonChallanObligation });
    if (
      credited.length !== pendingOutward.length ||
      !pendingOutward.every(({ id }) => settled.get(id)?.rentRemainingBalance === 0 && credited.some(
        (bill) => bill.id === id && bill.amountCredited === reconciliation.get(id)?.rentRemainingBalance,
      ))
    ) {
      throw new Error('Validation failed');
    }
  }
  const deliveryRemaining = deliveryId ? reconciliation.get(deliveryId)?.rentRemainingBalance ?? null : null;
  return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc: targetedDeliveryDoc ?? null, deliveryRemaining };
}
