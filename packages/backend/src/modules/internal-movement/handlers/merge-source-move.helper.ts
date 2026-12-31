import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { isHybridBagCategory, resolveEffectiveGrnRentType, type MergeGrnInput } from '@cold-storage/contracts';
import { resolveSettledThroughDate } from '../movement-historical-rent.helper.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { readLedgerBalance, type LedgerBalance } from '../../inventory/ledger-balance.js';
import {
  createSourceMergeSettlementPayment,
  resolveSourceRentObligation,
  type MergeSourceGrn,
  type SourceRentResolution,
} from './merge-grn.helper.js';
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
export async function closeSourceGrnOnMerge(
  params: CloseSourceGrnParams,
): Promise<{ summary: string; settlementBill: { deliveryId: string; challanNumber: string } | null }> {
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
        hybridQuantity: ledgerBalance.hybridBags, unclassifiedQuantity: ledgerBalance.unclassifiedBags,
        referenceType: 'DELIVERY', referenceId: `${movementId}-${sourceGrn.id}`,
        notes: `Merged into GRN ${targetGrnNumber} (${compTx}): ${remarks.trim()}`, createdBy: userId, createdAt: movementDate,
      },
    ],
    { session, ordered: true },
  );
  const settlementBill = await createMergeSourceSettlementBill({
    facilityId, sourceGrn, targetGrnNumber, movementId, movementDate, ledgerBalance,
    rentResolution, resolvedBagType, userId, session,
    confirmedSmallBags: params.confirmedSmallBags, confirmedBigBags: params.confirmedBigBags,
  });
  const sourceNote = formatMergeSourceAuditNote({
    targetGrnNumber, movementDate, ledgerBalance, rentResolution,
    customerName: sourceGrn.customerName, remarks, resolvedBagType,
  });
  const updatedSourceRemarks = sourceGrn.remarks ? `${sourceGrn.remarks}\n${sourceNote}` : sourceNote;

  const settledThrough = resolveSettledThroughDate({
    effectiveRentType: resolveEffectiveGrnRentType({ rentType: sourceGrn.rentType, inwardDate: sourceGrn.date, asOfDate: movementDate }),
    inwardDate: sourceGrn.date, movementDate, currentCompletedRentThrough: sourceGrn.completedRentThrough,
    settled: Boolean(settlementBill) || rentResolution.totalPaid >= rentResolution.sourceTotalDue,
  });
  await GrnModel.updateOne({ id: sourceGrn.id }, {
    $set: {
      status: 'CLOSED', remarks: updatedSourceRemarks,
      mergedIntoGrnId: targetGrnId, mergedIntoGrnNumber: targetGrnNumber, bagType: resolvedBagType,
      smallBags: isHybrid ? 0 : (params.confirmedSmallBags ?? sourceGrn.smallBags ?? ledgerBalance.smallBags),
      bigBags: isHybrid ? 0 : (params.confirmedBigBags ?? sourceGrn.bigBags ?? ledgerBalance.bigBags),
      isCompositionVerified: true, activeNetRent: 0, updatedAt: new Date(),
      ...(settledThrough ? { completedRentThrough: settledThrough } : {}),
    },
  }, { session });

  const summary = formatMergeSourceSummary({
    grnNumber: sourceGrn.grnNumber, inwardReceiptNumber: sourceGrn.inwardReceiptNumber, inwardDate: sourceGrn.date,
    customerName: sourceGrn.customerName, ledgerBalance, rentResolution, resolvedBagType,
  });
  return { summary, settlementBill };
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
  const hasExplicitRepack = Boolean(input.isRepackSelected && (input.repackedSmallBags != null || input.repackedBigBags != null || input.repackedBagCount != null || input.sourceQuantity != null));
  const targetBal = await readLedgerBalance(facilityId, targetGrn.id, session);
  const poolDefaultSmall = hasExplicitRepack ? prospectiveSmall + (input.targetSmallBags ?? targetBal.smallBags) : prospectiveSmall;
  const poolDefaultBig = hasExplicitRepack ? prospectiveBig + (input.targetBigBags ?? targetBal.bigBags) : prospectiveBig;
  const confirmed = validateMergeRepackedCounts({
    targetGrn: {
      bagType: targetGrn.bagType, bags: targetGrn.bags, smallBags: targetGrn.smallBags, bigBags: targetGrn.bigBags,
      bagPrice: targetGrn.bagPrice, smallBagPrice: targetGrn.smallBagPrice, bigBagPrice: targetGrn.bigBagPrice, date: targetGrn.date,
      grnNumber: targetGrn.grnNumber, isCompositionVerified: targetGrn.isCompositionVerified ?? null, rentType: targetGrn.rentType,
    },
    sourceGrns, repackedSmallBags: input.repackedSmallBags, repackedBigBags: input.repackedBigBags,
    repackedBagCount: input.repackedBagCount, sourceBagType: input.sourceBagType ?? null,
    sourceBagCategory: input.sourceBagCategory ?? null, sourceQuantity: input.sourceQuantity ?? null,
    sourceBagPrice: input.sourceBagPrice ?? null, sourceSeasonalBagPrice: input.sourceSeasonalBagPrice ?? null,
    sourceMonthlyBagPrice: input.sourceMonthlyBagPrice ?? null, repackBagPrice: input.repackBagPrice ?? null,
    totalMovedBags: prospectiveBags, defaultSmallMoved: poolDefaultSmall, defaultBigMoved: poolDefaultBig,
    movementDate: moveDate, isRepackSelected: input.isRepackSelected, sourceConfirmations: input.sourceConfirmations,
    targetConfirmation: { smallBags: input.targetSmallBags, bigBags: input.targetBigBags, bagType: input.targetBagType, bagCategory: input.targetBagCategory, quantity: input.targetQuantity, bagPrice: input.targetBagPrice, seasonalBagPrice: input.targetSeasonalBagPrice, monthlyBagPrice: input.targetMonthlyBagPrice, currentBags: targetBal.total, currentSmallBags: targetBal.smallBags, currentBigBags: targetBal.bigBags },
  });
  return { totalMovedBags: prospectiveBags, ...confirmed };
}

/** Structural guards in stable precedence order (CLOSED before zero-balance). */
export function assertSourceMergeable(sourceGrn: MergeSourceGrn, targetGrn: MergeSourceGrn, moveDate?: Date): void {
  const s = sourceGrn;
  if (s.status === 'CLOSED') throw new Error(`Source GRN '${s.grnNumber}' is already CLOSED`);
  if (s.commodityId !== targetGrn.commodityId) throw new Error(`Commodity mismatch: Source GRN '${s.grnNumber}' does not match Target GRN '${targetGrn.grnNumber}'`);
  if (s.loanStatus === 'TAKEN') throw new Error(`Source GRN '${s.grnNumber}' has an active loan hold`);
  const effectiveSourceRentType = resolveEffectiveGrnRentType({ rentType: s.rentType, inwardDate: s.date, asOfDate: moveDate ?? new Date() });
  const effectiveTargetRentType = resolveEffectiveGrnRentType({ rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: moveDate ?? new Date() });
  if (effectiveSourceRentType !== effectiveTargetRentType) {
    throw new Error(`Rent type mismatch: Source GRN '${s.grnNumber}' (${effectiveSourceRentType}) cannot merge into Target '${targetGrn.grnNumber}' (${effectiveTargetRentType}). Same rent type required.`);
  }
}

/** Price each source before any source is closed or billed. */
export async function prepareMergeSource(params: {
  facilityId: string; sourceGrn: MergeSourceGrn; targetGrn: MergeSourceGrn & { date: Date };
  input: MergeGrnInput; movementId: string; moveDate: Date; userId: string;
  session: mongoose.ClientSession; allocatedPayment?: number;
}): Promise<CloseSourceGrnParams> {
  const { facilityId, sourceGrn: s, targetGrn, input, movementId, moveDate, userId, session, allocatedPayment } = params;
  assertSourceMergeable(s, targetGrn, moveDate);
  const bal = await readLedgerBalance(facilityId, s.id, session);
  if (bal.total <= 0) throw new Error(`Source GRN '${s.grnNumber}' has zero remaining bags to merge`);
  const effectivePayment = allocatedPayment !== undefined ? allocatedPayment : input.sourcePaymentAmount;
  const sourceConf = input.sourceConfirmations?.[s.id];
  const isSourceHybrid = s.bagType === 'Hybrid' || isHybridBagCategory(s.bagType) || sourceConf?.category === 'Hybrid' || isHybridBagCategory(sourceConf?.category);
  const effectiveCategory = sourceConf?.category ?? (!input.isRepackSelected && input.sourceGrnIds.length === 1 ? (input.sourceBagCategory ?? (isSourceHybrid ? 'Hybrid' : undefined)) : (isSourceHybrid ? 'Hybrid' : undefined));

  const confirmedSmall = sourceConf?.smallBags ?? (!input.isRepackSelected && input.sourceGrnIds.length === 1 ? input.repackedSmallBags : undefined) ?? bal.smallBags;
  const confirmedBig = sourceConf?.bigBags ?? (!input.isRepackSelected && input.sourceGrnIds.length === 1 ? input.repackedBigBags : undefined) ?? bal.bigBags;

  const rentResolution = await resolveSourceRentObligation({
    facilityId, sourceGrn: { ...s, closingBags: bal.total }, targetGrnDate: targetGrn.date, movementDate: moveDate,
    targetGrnNumber: targetGrn.grnNumber,
    sourcePaymentAmount: effectivePayment, session,
    sourceBagCategory: effectiveCategory, sourceQuantity: sourceConf?.quantity ?? bal.total,
    sourceBagPrice: sourceConf?.bagPrice ?? (input.sourceGrnIds.length === 1 ? input.sourceBagPrice : undefined),
    sourceSeasonalBagPrice: sourceConf?.seasonalBagPrice ?? (input.sourceGrnIds.length === 1 ? input.sourceSeasonalBagPrice : undefined),
    sourceMonthlyBagPrice: sourceConf?.monthlyBagPrice ?? (input.sourceGrnIds.length === 1 ? input.sourceMonthlyBagPrice : undefined),
    yearlyHybridRates: sourceConf?.yearlyHybridRates ?? (input.sourceGrnIds.length === 1 ? input.yearlyHybridRates : undefined),
    confirmedSmallBags: confirmedSmall, confirmedBigBags: confirmedBig,
    isSingleSource: input.sourceGrnIds.length === 1,
    isRepackSelected: Boolean(input.isRepackSelected),
  });
  return {
    facilityId, sourceGrn: s, targetGrnNumber: targetGrn.grnNumber, targetGrnId: targetGrn.id,
    movementId, movementDate: moveDate, ledgerBalance: bal, rentResolution, remarks: input.remarks, userId, session,
    confirmedBagType: effectiveCategory, confirmedSmallBags: confirmedSmall, confirmedBigBags: confirmedBig,
  };
}
export async function processMergeSource(plan: CloseSourceGrnParams, input: MergeGrnInput) {
  const { facilityId, sourceGrn: s, targetGrnNumber, movementDate: moveDate, rentResolution, userId, session } = plan;
  const { summary, settlementBill } = await closeSourceGrnOnMerge(plan);
  const paymentDoc = rentResolution.paidAmount > 0
    ? await createSourceMergeSettlementPayment({
      facilityId, sourceGrn: s, targetGrnNumber, movementDate: moveDate,
      amountPaid: rentResolution.paidAmount, paymentMode: input.sourcePaymentMode,
      settlementBill: (rentResolution.incrementalBillAmount ?? 1) > 0 ? settlementBill : null,
      userId, session,
    })
    : undefined;
  return { summary, paymentDoc };
}
