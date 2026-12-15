import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import { resolveHybridPrice, type CreateDeliveryInput, type DeliveryChallan } from '@cold-storage/contracts';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { auditService } from '../../audit/audit.service.js';
import type { LedgerBalance } from '../../inventory/ledger-balance.js';
import { formatOutwardDeliveryTxNote } from './delivery-note.helper.js';
import { buildOutwardChallanSnapshot } from '../../common/hamali-resolution.js';
import { recordDeliveryInlinePayment, resolveEffectiveDeliveryObligation } from './delivery-payment.helper.js';
import { resolveSafeLedgerDrawdown } from './delivery-validation.helper.js';

export interface PersistOutwardChallanParams {
  facilityId: string;
  grn: {
    id: string;
    grnNumber: string;
    customerId: string;
    customerName: string;
    commodityId: string;
    commodityName: string;
    chamber: string;
    bagType: string;
    bagPrice?: number | null;
    activeMovementId?: string | null;
    bags: number;
    rentType: string;
    date: Date;
    rentAmount?: number | null;
    hamaliRate?: number | null;
    hamaliAmount?: number | null;
    marks?: string | null;
  };
  input: CreateDeliveryInput;
  deliveryDate: Date;
  challanNumber: string;
  deliveryId: string;
  gpNumber: string | null;
  deliveryRentCharge: number;
  isHybrid: boolean;
  finalSmall: number;
  finalBig: number;
  withdrawnTotal: number;
  available: LedgerBalance;
  hasUnclassifiedGenesis?: boolean;
  rentBalanceTotalPaid: number;
  idemKey?: string | null;
  userId: string;
  session: mongoose.ClientSession;
}

export async function persistOutwardChallanAndLedger(
  params: PersistOutwardChallanParams,
): Promise<DeliveryChallanDoc> {
  const {
    facilityId, grn, input, deliveryDate, challanNumber, deliveryId, gpNumber,
    deliveryRentCharge, isHybrid, finalSmall, finalBig, withdrawnTotal,
    available, hasUnclassifiedGenesis, rentBalanceTotalPaid, idemKey, userId, session,
  } = params;

  const dispatch = input.unclassifiedDispatch ?? input.confirmedDispatch ?? input;
  const bagPrice = isHybrid
    ? resolveHybridPrice(input.unclassifiedDispatch ? null : grn, dispatch.bagPrice).price
    : input.bagPrice;
  const marks = input.marks?.trim() || grn.marks || null;
  const outwardSnapshot = await buildOutwardChallanSnapshot({ grn, withdrawnTotal, deliveryRentCharge, session });
  const challanDocs = await DeliveryChallanModel.create(
    [
      {
        id: deliveryId, facilityId, challanNumber, date: deliveryDate,
        grnId: grn.id, grnNumber: grn.grnNumber, customerId: grn.customerId, customerName: grn.customerName,
        commodityId: grn.commodityId, commodityName: grn.commodityName, chamber: grn.chamber,
        bagType: isHybrid ? 'Hybrid' : (input.bagType ?? grn.bagType ?? 'S/B'), bagCategory: input.bagCategory || null, bagPrice: bagPrice ?? null,
        smallBags: finalSmall, bigBags: finalBig, marks, gpNumber,
        vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || null, driverName: input.driverName?.trim() || null,
        weight: input.weight ?? null, remarks: input.remarks?.trim() || null,
        rentCharge: deliveryRentCharge, status: 'ISSUED', issuedBy: userId,
        idempotencyKey: idemKey ?? null,
        unclassifiedDispatch: input.unclassifiedDispatch ?? null,
        confirmedDispatch: isHybrid && input.confirmedDispatch ? { ...input.confirmedDispatch, bagPrice } : input.confirmedDispatch ?? null,
        ...outwardSnapshot,
      },
    ],
    { session, ordered: true },
  );

  const { smallQuantity: txSmall, bigQuantity: txBig } = resolveSafeLedgerDrawdown(
    isHybrid, grn.bagType, finalSmall, finalBig, available, hasUnclassifiedGenesis,
  );
  const outwardNote = formatOutwardDeliveryTxNote({
    withdrawnTotal, finalSmall, finalBig, isHybrid, challanNumber, customRemarks: input.remarks,
  });

  await InventoryTransactionModel.create(
    [
      {
        id: `tx-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
        chamber: grn.chamber, commodityId: grn.commodityId,
        bagType: isHybrid ? 'Hybrid' : (input.bagType ?? grn.bagType ?? 'S/B'),
        transactionType: 'OUTWARD_DELIVERY' as const,
        smallQuantity: txSmall, bigQuantity: txBig,
        referenceType: 'DELIVERY' as const, referenceId: deliveryId,
        notes: outwardNote, createdBy: userId, createdAt: deliveryDate,
      },
    ],
    { session, ordered: true },
  );

  const effectiveObligation = await resolveEffectiveDeliveryObligation(facilityId, grn, session);
  const remainingLiability = Math.max(0, Number((effectiveObligation - rentBalanceTotalPaid).toFixed(2)));
  const { paidAmount } = await recordDeliveryInlinePayment({
    facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
    customerId: grn.customerId, customerName: grn.customerName,
    deliveryId, challanNumber, gpNumber, deliveryDate,
    paymentAmount: input.paymentAmount, paymentMode: input.paymentMode, paymentReference: input.paymentReference,
    remainingLiability, userId, session,
  });

  const closingTotal = available.total - withdrawnTotal;
  const totalPaidAfterDelivery = rentBalanceTotalPaid + paidAmount;
  const effectiveRemaining = Math.max(0, Number((effectiveObligation - totalPaidAfterDelivery).toFixed(2)));

  // Closure invariant: A GRN transitions to CLOSED when remaining stock reaches 0 and liabilities are settled.
  // If stock reaches 0 but liabilities remain, the GRN document stays OPEN under Pending Payment until settled.
  if (closingTotal === 0 && effectiveRemaining === 0) {
    await GrnModel.updateOne({ id: grn.id }, { $set: { status: 'CLOSED' } }, { session });
  }

  return challanDocs[0];
}

export async function logDeliveryIssuedAudit(
  facilityId: string,
  delivery: DeliveryChallan,
  userId: string,
): Promise<void> {
  await auditService.log({
    eventType: 'DELIVERY_ISSUED', severity: 'INFO', userId, facilityId, resource: 'delivery', resourceId: delivery.id,
    details: {
      activityDate: delivery.date instanceof Date ? delivery.date.toISOString().split('T')[0] : String(delivery.date).split('T')[0],
      challanNumber: delivery.challanNumber, grnId: delivery.grnId, grnNumber: delivery.grnNumber,
      customerId: delivery.customerId, customerName: delivery.customerName,
      bagType: delivery.bagType, bagCategory: delivery.bagCategory,
      totalBags: delivery.totalBags, smallBags: delivery.smallBags, bigBags: delivery.bigBags,
      rentCharge: delivery.rentCharge,
    },
  });
}
