import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { calculateHamaliAmount, isHybridBagCategory, resolveEffectiveGrnRentType, type MergeGrnInput, type RentPayment } from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { toPaymentEntity } from '../../rent/handlers/record-payment.handler.js';
import { counterService } from '../../common/counter.service.js';
import { readLedgerBalance, type LedgerBalance } from '../../inventory/ledger-balance.js';
import { resolveSourceRentObligation, type MergeSourceGrn, type SourceRentResolution } from './merge-grn.helper.js';
import { validateMergeRepackedCounts } from './merge-grn-validation.helper.js';
import { formatMergeSourceAuditNote, formatMergeSourceSummary } from './merge-grn-remarks.helper.js';
import { createMergeSourceSettlementBill } from './merge-source-settlement-bill.helper.js';

export interface CloseSourceGrnParams {
  facilityId: string; sourceGrn: MergeSourceGrn; targetGrnNumber: string; targetGrnId: string;
  movementId: string; movementDate: Date; ledgerBalance: LedgerBalance;
  rentResolution: SourceRentResolution; remarks: string; userId: string;
  session: mongoose.ClientSession; confirmedBagType?: string | null;
  confirmedSmallBags?: number; confirmedBigBags?: number;
}

export async function closeSourceGrnOnMerge(params: CloseSourceGrnParams): Promise<string> {
  const { facilityId, sourceGrn, targetGrnNumber, targetGrnId, movementId, movementDate, ledgerBalance, rentResolution, remarks, userId, session, confirmedBagType } = params;

  // Conforms strictly to @cold-storage/contracts SSOT:
  // When a source lot is merged out, record confirmed bag type and mark isCompositionVerified: true
  const resolvedBagType =
    confirmedBagType ||
    (sourceGrn.bagType === 'Hybrid' || isHybridBagCategory(sourceGrn.bagType) ? 'Hybrid' : (sourceGrn.bagType || 'S/B'));
  const isHybrid = resolvedBagType === 'Hybrid' || isHybridBagCategory(resolvedBagType);

  const compTx = isHybrid
    ? `Hybrid -${ledgerBalance.total}`
    : `Small -${ledgerBalance.smallBags}, Big -${ledgerBalance.bigBags}`;

  await InventoryTransactionModel.create(
    [
      {
        id: `tx-${randomUUID()}`, facilityId, grnId: sourceGrn.id, grnNumber: sourceGrn.grnNumber,
        chamber: sourceGrn.chamber, commodityId: sourceGrn.commodityId, bagType: sourceGrn.bagType,
        transactionType: 'OUTWARD_DELIVERY', smallQuantity: ledgerBalance.smallBags, bigQuantity: ledgerBalance.bigBags,
        referenceType: 'DELIVERY', referenceId: `${movementId}-${sourceGrn.id}`,
        notes: `Merged into GRN ${targetGrnNumber} (${compTx}): ${remarks.trim()}`, createdBy: userId, createdAt: movementDate,
      },
    ],
    { session, ordered: true },
  );

  await createMergeSourceSettlementBill({
    facilityId, sourceGrn, targetGrnNumber, movementDate, ledgerBalance,
    rentResolution, resolvedBagType, userId, session,
    confirmedSmallBags: params.confirmedSmallBags,
    confirmedBigBags: params.confirmedBigBags,
  });

  const sourceNote = formatMergeSourceAuditNote({
    targetGrnNumber,
    movementDate,
    ledgerBalance,
    rentResolution,
    customerName: sourceGrn.customerName,
    remarks,
    resolvedBagType,
  });
  const updatedSourceRemarks = sourceGrn.remarks ? `${sourceGrn.remarks}\n${sourceNote}` : sourceNote;

  await GrnModel.updateOne(
    { id: sourceGrn.id },
    {
      $set: {
        status: 'CLOSED', remarks: updatedSourceRemarks,
        mergedIntoGrnId: targetGrnId, mergedIntoGrnNumber: targetGrnNumber,
        bagType: resolvedBagType,
        smallBags: isHybrid ? 0 : (params.confirmedSmallBags ?? sourceGrn.smallBags ?? ledgerBalance.smallBags),
        bigBags: isHybrid ? 0 : (params.confirmedBigBags ?? sourceGrn.bigBags ?? ledgerBalance.bigBags),
        isCompositionVerified: true,
        rentAmount: rentResolution.effectiveRentAmount,
        updatedAt: new Date(),
      },
    },
    { session },
  );

  return formatMergeSourceSummary({
    grnNumber: sourceGrn.grnNumber,
    inwardReceiptNumber: sourceGrn.inwardReceiptNumber,
    inwardDate: sourceGrn.date,
    customerName: sourceGrn.customerName,
    ledgerBalance,
    rentResolution,
    resolvedBagType,
  });
}

/**
 * Pre-drain validation (D9): confirms the move composition from prospective
 * ledger balances BEFORE any source is drained, so a repack mismatch aborts
 * without partial side effects. Returns the confirmed credit for the target.
 * Enforces full merge only: 100% of each source GRN's stock is accounted for.
 */
export async function validateProspectiveMergeMove(params: {
  facilityId: string; targetGrn: MergeSourceGrn & { date: Date }; sourceGrns: MergeSourceGrn[];
  input: MergeGrnInput; moveDate: Date; session: mongoose.ClientSession;
}): Promise<{
  totalMovedBags: number;
  smallMoved: number;
  bigMoved: number;
  actualMovedBags: number;
  repackVariance: number;
  repackSourceBags: number;
  explicitConfirmation: boolean;
}> {
  const { facilityId, targetGrn, sourceGrns, input, moveDate, session } = params;
  let prospectiveBags = 0;
  let prospectiveSmall = 0;
  let prospectiveBig = 0;
  for (const s of sourceGrns) {
    assertSourceMergeable(s, targetGrn, moveDate);
    const bal = await readLedgerBalance(facilityId, s.id, session);
    if (bal.total <= 0) throw new Error(`Source GRN '${s.grnNumber}' has zero remaining bags to merge`);
    prospectiveBags += bal.total;
    prospectiveSmall += bal.smallBags;
    prospectiveBig += bal.bigBags;
  }
  const confirmed = validateMergeRepackedCounts({
    targetGrn: {
      bagType: targetGrn.bagType, bags: targetGrn.bags, smallBags: targetGrn.smallBags,
      bigBags: targetGrn.bigBags, smallBagPrice: targetGrn.smallBagPrice, bigBagPrice: targetGrn.bigBagPrice,
      date: targetGrn.date, grnNumber: targetGrn.grnNumber,
      isCompositionVerified: targetGrn.isCompositionVerified ?? null,
      rentType: targetGrn.rentType,
    },
    sourceGrns,
    repackedSmallBags: input.repackedSmallBags, repackedBigBags: input.repackedBigBags,
    repackedBagCount: input.repackedBagCount,
    sourceBagType: input.sourceBagType ?? null,
    sourceBagCategory: input.sourceBagCategory ?? null, sourceQuantity: input.sourceQuantity ?? null,
    sourceBagPrice: input.sourceBagPrice ?? null, sourceSeasonalBagPrice: input.sourceSeasonalBagPrice ?? null,
    sourceMonthlyBagPrice: input.sourceMonthlyBagPrice ?? null,
    totalMovedBags: prospectiveBags, defaultSmallMoved: prospectiveSmall, defaultBigMoved: prospectiveBig,
    movementDate: moveDate, isRepackSelected: input.isRepackSelected,
  });
  return { totalMovedBags: prospectiveBags, ...confirmed };
}

/** Structural guards in stable precedence order (CLOSED before zero-balance). */
export function assertSourceMergeable(sourceGrn: MergeSourceGrn, targetGrn: MergeSourceGrn, moveDate?: Date): void {
  const s = sourceGrn;
  if (s.status === 'CLOSED') throw new Error(`Source GRN '${s.grnNumber}' is already CLOSED`);
  if (s.commodityId !== targetGrn.commodityId) throw new Error(`Commodity mismatch: Source GRN '${s.grnNumber}' does not match Target GRN '${targetGrn.grnNumber}'`);
  if (s.loanStatus === 'TAKEN') throw new Error(`Source GRN '${s.grnNumber}' has an active loan hold`);
  const effectiveSourceRentType = resolveEffectiveGrnRentType({
    rentType: s.rentType, inwardDate: s.date, asOfDate: moveDate ?? new Date(),
  });
  const effectiveTargetRentType = resolveEffectiveGrnRentType({
    rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: moveDate ?? new Date(),
  });
  if (effectiveSourceRentType !== effectiveTargetRentType) {
    throw new Error(`Rent type mismatch: Source GRN '${s.grnNumber}' (${effectiveSourceRentType}) cannot merge into Target '${targetGrn.grnNumber}' (${effectiveTargetRentType}). Same rent type required.`);
  }
}

/** Per-source move step (full merge only). Moves all remaining stock and closes the source GRN. */
export async function processMergeSource(params: {
  facilityId: string; sourceGrn: MergeSourceGrn; targetGrn: MergeSourceGrn & { date: Date };
  input: MergeGrnInput; movementId: string; moveDate: Date; userId: string;
  session: mongoose.ClientSession; allocatedPayment?: number;
}): Promise<{ movedTotal: number; movedSmall: number; movedBig: number; summary: string; pendingRent: number; paidAmount: number; paymentDoc?: RentPayment }> {
  const { facilityId, sourceGrn: s, targetGrn, input, movementId, moveDate, userId, session, allocatedPayment } = params;
  assertSourceMergeable(s, targetGrn, moveDate);
  const bal = await readLedgerBalance(facilityId, s.id, session);
  if (bal.total <= 0) throw new Error(`Source GRN '${s.grnNumber}' has zero remaining bags to merge`);
  const effectivePayment = allocatedPayment !== undefined ? allocatedPayment : input.sourcePaymentAmount;
  const sourceConf = input.sourceConfirmations?.[s.id];
  const isSourceHybrid = s.bagType === 'Hybrid' || isHybridBagCategory(s.bagType) || sourceConf?.category === 'Hybrid' || isHybridBagCategory(sourceConf?.category);
  const effectiveCategory = sourceConf?.category ?? (input.sourceGrnIds.length === 1 ? (input.sourceBagCategory ?? (isSourceHybrid ? 'Hybrid' : undefined)) : (isSourceHybrid ? 'Hybrid' : undefined));

  const confirmedSmall = sourceConf?.smallBags ?? (input.sourceGrnIds.length === 1 ? input.repackedSmallBags : undefined) ?? (bal.smallBags > 0 ? bal.smallBags : undefined);
  const confirmedBig = sourceConf?.bigBags ?? (input.sourceGrnIds.length === 1 ? input.repackedBigBags : undefined) ?? (bal.bigBags > 0 ? bal.bigBags : undefined);

  const rentResolution = await resolveSourceRentObligation({
    facilityId, sourceGrn: s, targetGrnDate: targetGrn.date, movementDate: moveDate,
    targetGrnNumber: targetGrn.grnNumber,
    sourcePaymentAmount: effectivePayment, sourcePaymentMode: input.sourcePaymentMode, userId, session,
    sourceBagCategory: effectiveCategory, sourceQuantity: sourceConf?.quantity ?? bal.total,
    sourceBagPrice: sourceConf?.bagPrice ?? (input.sourceGrnIds.length === 1 ? input.sourceBagPrice : s.bagPrice),
    sourceSeasonalBagPrice: sourceConf?.seasonalBagPrice ?? (input.sourceGrnIds.length === 1 ? input.sourceSeasonalBagPrice : (s.smallBagPrice ?? s.bagPrice)),
    sourceMonthlyBagPrice: sourceConf?.monthlyBagPrice ?? (input.sourceGrnIds.length === 1 ? input.sourceMonthlyBagPrice : (s.bigBagPrice ?? s.bagPrice)),
    confirmedSmallBags: confirmedSmall, confirmedBigBags: confirmedBig,
    isSingleSource: input.sourceGrnIds.length === 1,
    isRepackSelected: Boolean(input.isRepackSelected),
  });
  const summary = await closeSourceGrnOnMerge({
    facilityId, sourceGrn: s, targetGrnNumber: targetGrn.grnNumber, targetGrnId: targetGrn.id,
    movementId, movementDate: moveDate, ledgerBalance: bal, rentResolution, remarks: input.remarks, userId, session,
    confirmedBagType: effectiveCategory,
    confirmedSmallBags: confirmedSmall,
    confirmedBigBags: confirmedBig,
  });
  return { movedTotal: bal.total, movedSmall: confirmedSmall ?? bal.smallBags, movedBig: confirmedBig ?? bal.bigBags, summary, pendingRent: rentResolution.rentBal.remainingBalance, paidAmount: rentResolution.paidAmount, paymentDoc: rentResolution.paymentDoc };
}

/** Settles pending Target GRN inward handling Hamali from merge payment pool. */
export async function settleTargetHamaliPayment(params: {
  facilityId: string;
  targetGrn: MergeSourceGrn & { id: string; grnNumber: string; bags: number; commodityId: string; customerId?: string; customerName: string };
  moveDate: Date;
  allocatedPayment: number;
  paymentMode?: string | null;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ paidAmount: number; paymentDoc?: RentPayment }> {
  const { facilityId, targetGrn, moveDate, allocatedPayment, paymentMode, userId, session } = params;
  if (allocatedPayment <= 0.01) return { paidAmount: 0 };

  const targetPaid = (await rentRepository.findPaymentsByGrnId(facilityId, targetGrn.id, session))
    .reduce((sum, p) => sum + p.amountPaid, 0);
  const commodity = await CommodityModel.findOne({ id: targetGrn.commodityId }, null, { session }).lean().exec();
  const rate = (commodity?.isHamaliApplicable ?? (commodity?.hamaliRate ?? 0) > 0) ? (commodity?.hamaliRate ?? 0) : 0;
  const targetHamaliAmount = calculateHamaliAmount(targetGrn.bags, rate);
  const targetDue = Math.max(0, targetHamaliAmount - targetPaid);
  const payAmount = Math.min(allocatedPayment, targetDue);

  if (payAmount > 0) {
    const receiptNumber = await counterService.generateRentReceiptNumber(facilityId, moveDate, session);
    const payDoc = await rentRepository.createPayment({
      id: `rent-pay-${randomUUID()}`, facilityId, grnId: targetGrn.id, grnNumber: targetGrn.grnNumber,
      customerId: targetGrn.customerId, customerName: targetGrn.customerName,
      receiptNumber, amountPaid: payAmount, paymentMode: (paymentMode ?? 'Cash') as 'Cash' | 'UPI',
      paymentDate: moveDate, notes: `Merge settlement: Target GRN ${targetGrn.grnNumber} Hamali handling`, createdBy: userId,
    }, session);
    return { paidAmount: payAmount, paymentDoc: toPaymentEntity(payDoc) };
  }
  return { paidAmount: 0 };
}
