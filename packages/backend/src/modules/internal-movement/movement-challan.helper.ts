import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  computeIncrementalSettlementBillAmount,
  type ChallanBillScope,
  type PaymentMode,
  type RentPayment,
  type RepackBillingDecision,
} from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { counterService } from '../common/counter.service.js';
import { computeRentBalance, type RentBalance } from '../common/rent-balance.js';
import { rentRepository, toPaymentEntity } from '../rent/rent.repository.js';

export interface InsertMovementChallanParams {
  idPrefix: string;
  facilityId: string;
  grnId: string;
  grnNumber: string;
  customerId: string;
  customerName: string;
  commodityId: string;
  commodityName: string;
  chamber: string;
  bagType: string;
  smallBags: number;
  bigBags: number;
  marks: string | null;
  rentCharge: number;
  remarks: string;
  date: Date;
  userId: string;
  session: mongoose.ClientSession;
  movementId?: string | null;
  billScope?: ChallanBillScope | null;
  hamaliGenerationMode?: RepackBillingDecision | null;
  billedSmallRate?: number | null;
  billedBigRate?: number | null;
  billedHamaliRate?: number | null;
  billedHamaliBags?: number | null;
  billedNetRentAmount?: number | null;
  billedHamaliAmount?: number | null;
}

/** Inserts an ISSUED internal-movement settlement or billing delivery challan inside the session. */
export async function insertInternalMovementChallanBill(
  params: InsertMovementChallanParams,
): Promise<{ deliveryId: string; challanNumber: string }> {
  if ((params.billedHamaliAmount ?? 0) !== 0 || params.billScope === 'REPACK_NEW_BAGS') {
    throw new Error('Hamali requires a physical Outward');
  }
  const challanNumber = await counterService.generateDeliveryChallanNumber(
    params.facilityId,
    params.date,
    params.session,
  );
  const deliveryId = `${params.idPrefix}-${randomUUID()}`;

  await DeliveryChallanModel.create(
    [
      {
        id: deliveryId,
        facilityId: params.facilityId,
        challanNumber,
        date: params.date,
        grnId: params.grnId,
        grnNumber: params.grnNumber,
        customerId: params.customerId,
        customerName: params.customerName,
        commodityId: params.commodityId,
        commodityName: params.commodityName,
        chamber: params.chamber,
        bagType: params.bagType,
        smallBags: params.smallBags,
        bigBags: params.bigBags,
        marks: params.marks,
        gpNumber: null,
        rentCharge: params.rentCharge,
        status: 'ISSUED',
        issuedBy: params.userId,
        remarks: params.remarks,
        movementId: params.movementId ?? null,
        billScope: params.billScope ?? null,
        hamaliGenerationMode: params.hamaliGenerationMode ?? null,
        billedSmallRate: params.billedSmallRate ?? null,
        billedBigRate: params.billedBigRate ?? null,
        billedHamaliRate: params.billedHamaliRate ?? null,
        billedHamaliBags: params.billedHamaliBags ?? null,
        billedNetRentAmount: params.billedNetRentAmount ?? params.rentCharge,
        billedHamaliAmount: 0,
      },
    ],
    { session: params.session, ordered: true },
  );

  return { deliveryId, challanNumber };
}

/** Records a transfer settlement receipt inside the transaction session. */
export async function recordTransferSettlementPayment(params: {
  facilityId: string;
  grnId: string;
  grnNumber: string;
  billedCustomerId: string;
  billedCustomerName: string;
  newCustomerName: string;
  deliveryId?: string | null;
  challanNumber?: string | null;
  amountPaid: number;
  paymentMode: PaymentMode;
  paymentNotes?: string | null;
  movementDate: Date;
  totalDue: number;
  totalPaid: number;
  remainingBalance: number;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ paymentRecord: RentPayment; effectiveRentBal: RentBalance }> {
  const {
    facilityId, grnId, grnNumber, billedCustomerId, billedCustomerName, newCustomerName,
    deliveryId, challanNumber, amountPaid, paymentMode, paymentNotes, movementDate,
    totalDue, totalPaid, remainingBalance, userId, session,
  } = params;
  if (amountPaid > remainingBalance) {
    throw new Error(
      `Requested settlement ₹${amountPaid} exceeds remaining rent balance of ₹${remainingBalance}`,
    );
  }
  const receiptNumber = await counterService.generateRentReceiptNumber(facilityId, movementDate, session);
  const paymentDoc = await rentRepository.createPayment(
    {
      id: `rp-${randomUUID()}`,
      facilityId,
      grnId,
      grnNumber,
      customerId: billedCustomerId,
      customerName: billedCustomerName,
      deliveryId: deliveryId ?? null,
      challanNumber: challanNumber ?? null,
      receiptNumber,
      amountPaid,
      paymentMode,
      paymentDate: movementDate,
      notes: paymentNotes?.trim() || `Settled upon ownership transfer to ${newCustomerName}`,
      createdBy: userId,
    },
    session,
  );
  return {
    paymentRecord: toPaymentEntity(paymentDoc),
    effectiveRentBal: computeRentBalance(totalDue, totalPaid + amountPaid),
  };
}

/** Resolves net unbilled settlement amount by excluding prior ISSUED challans and pre-challan payments. */
export async function resolveUnbilledSettlementDelta(params: {
  facilityId: string;
  grnId: string;
  totalObligation: number;
  session?: mongoose.ClientSession;
}): Promise<number> {
  const { facilityId, grnId, totalObligation, session } = params;
  const [priorChallans, payments] = await Promise.all([
    DeliveryChallanModel.find(
      { facilityId, grnId, status: 'ISSUED' },
      { id: 1, challanNumber: 1, rentCharge: 1, date: 1, createdAt: 1 },
      { session },
    ).lean().exec(),
    rentRepository.findPaymentsByGrnId(facilityId, grnId, session),
  ]);
  return computeIncrementalSettlementBillAmount({ totalObligation, priorChallans, payments });
}
