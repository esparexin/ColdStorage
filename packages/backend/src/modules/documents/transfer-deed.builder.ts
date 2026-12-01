import type { TransferDeedDocumentDto } from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import {
  getFacilitySubHeader,
  getVerifiedOrganization,
} from './document-headers.helper.js';

/** Resolves transfer deed settlement terms distinguishing full settlement, seller billing, and buyer carry-forward. */
export function resolveTransferDeedSettlement(params: {
  remainingBalance: number;
  totalPaid: number;
  fromCustomerId?: string | null;
  payment?: { amountPaid: number; receiptNumber?: string | null } | null;
  settlementChallan?: { customerId?: string | null; challanNumber?: string | null } | null;
}): {
  paymentDecision: 'SETTLE_NOW' | 'AGREED_PENDING';
  settledAmount: number;
  rentReceiptNumber: string | null;
  carriedRentAmount: number;
} {
  const remaining = params.remainingBalance || 0;
  if (remaining <= 0) {
    return {
      paymentDecision: 'SETTLE_NOW',
      settledAmount: params.payment?.amountPaid ?? (params.totalPaid || 0),
      rentReceiptNumber: params.payment?.receiptNumber || null,
      carriedRentAmount: 0,
    };
  }
  const isBilledToSeller =
    Boolean(params.fromCustomerId) &&
    params.settlementChallan?.customerId === params.fromCustomerId;
  if (isBilledToSeller) {
    return {
      paymentDecision: 'SETTLE_NOW',
      settledAmount: params.payment?.amountPaid ?? (params.totalPaid || 0),
      rentReceiptNumber: params.payment?.receiptNumber || params.settlementChallan?.challanNumber || null,
      carriedRentAmount: remaining,
    };
  }
  return {
    paymentDecision: 'AGREED_PENDING',
    settledAmount: params.payment?.amountPaid ?? (params.totalPaid || 0),
    rentReceiptNumber: params.payment?.receiptNumber || null,
    carriedRentAmount: remaining,
  };
}

export async function buildTransferDeedDto(
  facilityId: string,
  movementId: string,
  userId: string,
): Promise<TransferDeedDocumentDto> {
  const organization = await getVerifiedOrganization();
  const facility = await getFacilitySubHeader(facilityId);

  const movement = await InternalMovementModel.findOne({ id: movementId, facilityId }).lean().exec();
  if (!movement) {
    throw new Error('MOVEMENT_NOT_FOUND: Ownership transfer movement not found');
  }
  if (movement.movementType !== 'TRANSFER_OWNERSHIP') {
    throw new Error('INVALID_MOVEMENT_TYPE: Specified movement is not an ownership transfer');
  }

  const grn = await GrnModel.findOne({ id: movement.grnId || movement.targetGrnId, facilityId }).lean().exec();
  if (!grn) {
    throw new Error('GRN_NOT_FOUND: GRN record not found for transfer movement');
  }

  const payment = await RentPaymentModel.findOne({
    facilityId,
    grnId: grn.id,
    paymentDate: movement.movementDate,
  }).sort({ createdAt: -1 }).lean().exec();

  const settlementChallan = movement.financialSnapshot.remainingBalance > 0
    ? (await DeliveryChallanModel.find({
        facilityId,
        grnId: grn.id,
        date: movement.movementDate,
      }).sort({ createdAt: -1 }).lean().exec()).find((c) => c.id.startsWith('del-trf-')) ?? null
    : null;

  const settlement = resolveTransferDeedSettlement({
    remainingBalance: movement.financialSnapshot.remainingBalance,
    totalPaid: movement.financialSnapshot.totalPaid,
    fromCustomerId: movement.fromCustomerId,
    payment,
    settlementChallan,
  });
  const isHybrid = movement.resultingBagType === 'Hybrid' || grn.bagType === 'Hybrid';

  return {
    organization,
    facility,
    transferInvoiceNumber: movement.transferInvoiceNumber || `TRF-INV-GEN-${movement.id.slice(-4)}`,
    movementDate: movement.movementDate,
    grnNumber: grn.grnNumber,
    commodityName: grn.commodityName,
    chamber: movement.destinationChamber || grn.chamber,
    storageMark: grn.storageMark || grn.grnNumber,
    partyMark: grn.partyMark || null,
    sellerId: movement.fromCustomerId || 'N/A',
    sellerName: movement.fromCustomerName || 'Previous Owner',
    buyerId: movement.toCustomerId || grn.customerId,
    buyerName: movement.toCustomerName || grn.customerName,
    transferredBags: movement.totalBagsMoved || grn.bags,
    smallBags: movement.smallBagsMoved || 0,
    bigBags: movement.bigBagsMoved || 0,
    bagType: movement.resultingBagType || grn.bagType,
    isHybrid,
    transferFeeCharged: movement.transferFeeCharged || 0,
    feePayer: movement.feePayer || null,
    repackHamaliCharge: movement.hamaliCharge ?? 0,
    repackHamaliRate: movement.hamaliRate ?? 0,
    repackHamaliBags: movement.hamaliBags ?? 0,
    paymentDecision: settlement.paymentDecision,
    settledAmount: settlement.settledAmount,
    rentReceiptNumber: settlement.rentReceiptNumber,
    carriedRentAmount: settlement.carriedRentAmount,
    totalRentObligation: movement.financialSnapshot.rentAmount || 0,
    remarks: movement.remarks || null,
    generatedAt: new Date(),
    generatedBy: userId,
  };
}
