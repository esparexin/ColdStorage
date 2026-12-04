import type { ClientSession } from 'mongoose';
import { CommodityModel } from '../../database/models/commodity.model.js';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { computeFirstSeasonHamali } from '../common/hamali-resolution.js';
import { computeRentBalance } from '../common/rent-balance.js';
import { rentExtensionRepository } from './rent-extension.repository.js';
import { rentRepository } from './rent.repository.js';

/** Authoritative ledger aggregation inside the record-payment transaction session. */
export async function resolveLockedGrnObligationForPayment(
  facilityId: string,
  grn: GrnDoc,
  session: ClientSession,
): Promise<{ totalDue: number; totalPaidBefore: number; remainingBalance: number }> {
  const totalPaidBefore = await rentRepository.getTotalPaidForGrn(facilityId, grn.id, session);
  const outwardInfo = await rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session);
  const [commodity, extensions] = await Promise.all([
    CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec(),
    rentExtensionRepository.findExtensionsByGrn(facilityId, grn.id, session),
  ]);
  const hamaliShare =
    grn.rentAmount > 0
      ? computeFirstSeasonHamali(grn.bags, commodity, extensions, grn.hamaliRate, grn.hamaliAmount)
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
  return { totalDue, totalPaidBefore, remainingBalance: balanceBefore.remainingBalance };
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
  const { totalDue, totalPaidBefore, remainingBalance } =
    await resolveLockedGrnObligationForPayment(facilityId, grn, session);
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
  const deliveryRemaining = Math.max(0, Number((deliveryRentCharge - deliveryPaidBefore).toFixed(2)));
  return { totalDue, totalPaidBefore, remainingBalance, targetedDeliveryDoc, deliveryRemaining };
}
