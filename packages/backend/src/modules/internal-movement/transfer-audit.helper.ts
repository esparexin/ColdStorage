import type mongoose from 'mongoose';
import {
  isHybridBagCategory,
  type Grn,
  type InternalMovementRecord,
  type RentPayment,
  type TransferOwnershipInput,
} from '@cold-storage/contracts';
import { CustomerModel } from '../../database/models/customer.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { auditService } from '../audit/audit.service.js';
import type { RentBalance } from '../common/rent-balance.js';

/** Locks and loads target GRN and receiving customer for ownership transfer. */
export async function loadTransferGrnAndCustomer(
  facilityId: string,
  input: TransferOwnershipInput,
  session: mongoose.ClientSession,
) {
  const grn = await GrnModel.findOneAndUpdate(
    { id: toEqId(input.grnId), facilityId: toEqId(facilityId) },
    { $set: { updatedAt: new Date() } },
    { session, new: true },
  ).lean().exec();
  if (!grn) throw new Error(`GRN '${input.grnId}' not found in facility '${facilityId}'`);
  if (grn.status === 'CLOSED') throw new Error(`Cannot transfer ownership of CLOSED GRN '${grn.grnNumber}'`);
  if (grn.loanStatus === 'TAKEN') throw new Error(`Cannot transfer ownership: Active loan hold against GRN '${grn.grnNumber}'`);
  if (grn.customerId === input.newCustomerId) throw new Error('New customer must be different from current customer');

  const newCustomer = await CustomerModel.findOne({ id: toEqId(input.newCustomerId) }, null, { session }).lean().exec();
  if (!newCustomer) throw new Error(`Customer '${input.newCustomerId}' not found`);
  if (!newCustomer.isActive) throw new Error(`Customer '${newCustomer.name}' is inactive`);
  if (!newCustomer.facilityIds.includes(facilityId)) throw new Error(`Customer '${newCustomer.name}' is not assigned to facility '${facilityId}'`);

  return { grn, newCustomer };
}

/** Formats canonical transfer deed remark appended to GRN remarks. */
export function formatTransferAuditNote(params: {
  transferDateStr: string; fromName: string; fromId: string; toName: string; toId: string;
  totalBags: number; smallBags: number; bigBags: number; bagType: string;
  transferInvoiceNumber?: string | null;
  paymentRecord?: RentPayment; effectiveRentBal: RentBalance; remarks: string;
}): string {
  const { transferDateStr, fromName, fromId, toName, toId, totalBags, smallBags, bigBags, bagType, transferInvoiceNumber, paymentRecord, effectiveRentBal, remarks } = params;
  const isHybrid = bagType === 'Hybrid' || isHybridBagCategory(bagType);
  const compositionDetail = isHybrid ? `+${totalBags} bags (Hybrid)` : `+${totalBags} bags (S: ${smallBags} • B: ${bigBags}, BagType: ${bagType})`;
  const invoiceDetail = transferInvoiceNumber ? ` Invoice: #${transferInvoiceNumber}` : '';
  const prefix = `[OWNERSHIP TRANSFERRED on ${transferDateStr}: ${compositionDetail}${invoiceDetail} from ${fromName} (ID: ${fromId}) to ${toName} (ID: ${toId}).`;
  if (paymentRecord) {
    return `${prefix} Settled at transfer: ₹${paymentRecord.amountPaid} (Receipt #${paymentRecord.receiptNumber}). Rent obligation: ₹${effectiveRentBal.rentAmount} (Status: Settled). Reason: ${remarks.trim()}]`;
  }
  if (effectiveRentBal.remainingBalance > 0) {
    return `${prefix} Pending rent obligation: ₹${effectiveRentBal.remainingBalance} carried forward under agreed pending terms. Rent obligation: ₹${effectiveRentBal.rentAmount} (Prior collected: ₹${effectiveRentBal.totalPaid}). Reason: ${remarks.trim()}]`;
  }
  return `${prefix} Rent obligation: ₹${effectiveRentBal.rentAmount} previously settled (Prior collected: ₹${effectiveRentBal.totalPaid}). Reason: ${remarks.trim()}]`;
}

/** Builds MongoDB `$set` update payload for ownership-transferred GRN state. */
export function buildTransferGrnUpdateFields(params: {
  newCustomer: { id: string; name: string }; finalChamber: string; resultingBagType: string;
  finalBags: number; finalSmall: number; finalBig: number; updatedRemarks: string;
  referenceWeight?: number | null; effectiveObligation: number; isHybrid: boolean;
  input: TransferOwnershipInput;
  existingGrnBags?: number | null;
  isExplicitRepack?: boolean;
  movementId?: string;
  repackedCommodityHamaliRate?: number;
  lockInwardHamaliRate?: number;
  lockInwardHamaliAmount?: number;
  fallbackRates?: { smallRate: number; bigRate: number } | null;
  preserveHybridAgreement?: boolean;
  existingSmallBagPrice?: number | null;
  existingBigBagPrice?: number | null;
}): Record<string, unknown> {
  const {
    newCustomer, finalChamber, resultingBagType, finalBags, finalSmall, finalBig,
    updatedRemarks, referenceWeight, effectiveObligation, isHybrid, input,
    existingGrnBags, isExplicitRepack = false, movementId, repackedCommodityHamaliRate, lockInwardHamaliRate, lockInwardHamaliAmount,
    fallbackRates, existingSmallBagPrice, existingBigBagPrice,
  } = params;
  // Preserve original intake `grn.bags` after partial deliveries when no physical repacking occurred.
  const preservedBags = !isExplicitRepack && typeof existingGrnBags === 'number' && existingGrnBags > 0
    ? existingGrnBags
    : finalBags;
  const isResHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const updateFields: Record<string, unknown> = {
    customerId: newCustomer.id, customerName: newCustomer.name, chamber: finalChamber, bagType: resultingBagType,
    bags: preservedBags, smallBags: isResHybrid ? 0 : finalSmall, bigBags: isResHybrid ? 0 : finalBig,
    isCompositionVerified: true, remarks: updatedRemarks, updatedAt: new Date(),
  };
  if (referenceWeight !== undefined && referenceWeight !== null) updateFields.totalBagsWeight = referenceWeight;
  if (input.partyMark !== undefined) updateFields.partyMark = input.partyMark?.trim() || null;
  if (effectiveObligation > 0) updateFields.rentAmount = effectiveObligation;
  if (lockInwardHamaliAmount != null) {
    updateFields.hamaliAmount = lockInwardHamaliAmount;
    if (lockInwardHamaliRate != null) updateFields.hamaliRate = lockInwardHamaliRate;
  }
  if (isExplicitRepack && movementId) {
    updateFields.activeMovementId = movementId;
    if (repackedCommodityHamaliRate != null && repackedCommodityHamaliRate >= 0) {
      updateFields.activeHamaliRate = repackedCommodityHamaliRate;
    }
  }
  if (!isExplicitRepack && !isResHybrid && fallbackRates) {
    if (existingSmallBagPrice == null && fallbackRates.smallRate > 0) updateFields.smallBagPrice = fallbackRates.smallRate;
    if (existingBigBagPrice == null && fallbackRates.bigRate > 0) updateFields.bigBagPrice = fallbackRates.bigRate;
  } else if (isExplicitRepack && !isResHybrid && fallbackRates) {
    if (existingSmallBagPrice == null && fallbackRates.smallRate > 0) updateFields.smallBagPrice = fallbackRates.smallRate;
    if (existingBigBagPrice == null && fallbackRates.bigRate > 0) updateFields.bigBagPrice = fallbackRates.bigRate;
  }
  if ((isExplicitRepack || !params.preserveHybridAgreement) && (isHybrid || isResHybrid)) {
    const seasonal = isExplicitRepack ? (input.repackSeasonalBagPrice ?? input.repackBagPrice) : input.sourceSeasonalBagPrice;
    const monthly = isExplicitRepack ? (input.repackMonthlyBagPrice ?? input.repackBagPrice) : input.sourceMonthlyBagPrice;
    const flat = isExplicitRepack ? (input.repackBagPrice ?? seasonal ?? monthly) : input.sourceBagPrice;
    if (typeof flat === 'number' && flat > 0) updateFields.bagPrice = flat;
    if (typeof seasonal === 'number' && seasonal > 0) updateFields.smallBagPrice = seasonal;
    if (typeof monthly === 'number' && monthly > 0) updateFields.bigBagPrice = monthly;
  }
  return updateFields;
}

/** Writes the post-commit ownership transfer audit event matching Phase 10 audit schema. */
export async function logTransferAuditEvent(params: {
  userId: string; facilityId: string; grnEntity: Grn; movementRecord: InternalMovementRecord;
  previousStock: { total: number; smallBags: number; bigBags: number };
  resultPayment?: RentPayment; repackChallanNumber?: string | null; input: TransferOwnershipInput;
}): Promise<void> {
  const { userId, facilityId, grnEntity, movementRecord, previousStock, resultPayment, repackChallanNumber, input } = params;
  await auditService.log({
    eventType: 'INTERNAL_MOVEMENT_TRANSFER', severity: 'INFO', userId, facilityId,
    resource: 'grn', resourceId: grnEntity.id,
    details: {
      activityDate: movementRecord.movementDate instanceof Date
        ? movementRecord.movementDate.toISOString().split('T')[0]
        : String(movementRecord.movementDate).split('T')[0],
      grnNumber: grnEntity.grnNumber, transactionType: 'TRANSFER_OWNERSHIP',
      fromCustomerId: movementRecord.fromCustomerId ?? null, fromCustomer: movementRecord.fromCustomerName,
      toCustomerId: movementRecord.toCustomerId ?? input.newCustomerId, toCustomer: movementRecord.toCustomerName,
      confirmedSmallBags: input.confirmedSmallBags ?? null, confirmedBigBags: input.confirmedBigBags ?? null,
      sourceBagCategory: input.sourceBagCategory ?? null, sourceQuantity: input.sourceQuantity ?? null, previousStock,
      confirmedBagComposition: { smallBags: input.confirmedSmallBags ?? null, bigBags: input.confirmedBigBags ?? null, quantity: input.sourceQuantity ?? null },
      newStockComposition: { total: movementRecord.totalBagsMoved, smallBags: movementRecord.smallBagsMoved, bigBags: movementRecord.bigBagsMoved, bagType: movementRecord.resultingBagType },
      transferInvoiceNumber: movementRecord.transferInvoiceNumber ?? null,
      billReferences: {
        receiptNumber: resultPayment?.receiptNumber ?? null, amountPaid: resultPayment?.amountPaid ?? 0,
        paymentDecision: input.paymentDecision, hamaliCharge: movementRecord.hamaliCharge ?? 0,
        repackChallanNumber: repackChallanNumber ?? null,
        transferInvoiceNumber: movementRecord.transferInvoiceNumber ?? null,
      },
      pendingRent: movementRecord.financialSnapshot.remainingBalance, paymentDecision: input.paymentDecision,
      receiptNumber: resultPayment?.receiptNumber ?? null, amountPaidAtTransfer: resultPayment?.amountPaid ?? 0, remarks: input.remarks,
    },
  });
}
