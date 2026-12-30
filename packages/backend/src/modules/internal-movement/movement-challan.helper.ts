import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  type ChallanBillScope,
  type PaymentMode,
  type PeriodRatesByKey,
  type RentPayment,
  type RepackBillingDecision,
  type YearlyHybridRates,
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
  marks?: string | null;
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
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  billedHamaliRate?: number | null;
  billedHamaliBags?: number | null;
  billedNetRentAmount?: number | null;
  billedHamaliAmount?: number | null;
  yearlyHybridRates?: YearlyHybridRates;
  periodRatesByKey?: PeriodRatesByKey;
}

export interface ChallanRateSnapshotSource {
  billedSmallRate?: number | null;
  billedBigRate?: number | null;
  bagPrice?: number | null;
  seasonalBagPrice?: number | null;
  monthlyBagPrice?: number | null;
  yearlyHybridRates?: YearlyHybridRates;
  periodRatesByKey?: PeriodRatesByKey;
}

/** Extracts defined persisted rate snapshot fields without emitting null placeholders. */
export function pickChallanRateSnapshot(src?: ChallanRateSnapshotSource | null) {
  if (!src) return {};
  return {
    ...(src.billedSmallRate != null ? { billedSmallRate: src.billedSmallRate } : {}),
    ...(src.billedBigRate != null ? { billedBigRate: src.billedBigRate } : {}),
    ...(src.bagPrice != null ? { bagPrice: src.bagPrice } : {}),
    ...(src.seasonalBagPrice != null ? { seasonalBagPrice: src.seasonalBagPrice } : {}),
    ...(src.monthlyBagPrice != null ? { monthlyBagPrice: src.monthlyBagPrice } : {}),
    ...(src.yearlyHybridRates ? { yearlyHybridRates: src.yearlyHybridRates } : {}),
    ...(src.periodRatesByKey ? { periodRatesByKey: src.periodRatesByKey } : {}),
  };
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
        marks: params.marks ?? undefined,
        rentCharge: params.rentCharge,
        status: 'ISSUED',
        issuedBy: params.userId,
        remarks: params.remarks,
        movementId: params.movementId ?? undefined,
        billScope: params.billScope ?? undefined,
        hamaliGenerationMode: params.hamaliGenerationMode ?? undefined,
        billedSmallRate: params.billedSmallRate ?? undefined,
        billedBigRate: params.billedBigRate ?? undefined,
        bagPrice: params.bagPrice ?? undefined,
        seasonalBagPrice: params.seasonalBagPrice ?? undefined,
        monthlyBagPrice: params.monthlyBagPrice ?? undefined,
        billedHamaliRate: params.billedHamaliRate ?? undefined,
        billedHamaliBags: params.billedHamaliBags ?? undefined,
        billedNetRentAmount: params.billedNetRentAmount ?? params.rentCharge,
        billedHamaliAmount: 0,
        ...(params.yearlyHybridRates ? { yearlyHybridRates: params.yearlyHybridRates } : {}),
        ...(params.periodRatesByKey ? { periodRatesByKey: params.periodRatesByKey } : {}),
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
