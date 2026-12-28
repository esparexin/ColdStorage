import {
  appendGrnRemarks,
  isHybridBagCategory,
  type BagType,
  type MergeGrnInput,
} from '@cold-storage/contracts';

export interface BuildMergeTargetUpdatesParams {
  destinationChamber: string; resultingBagType: BagType; newBags: number; newSmall: number; newBig: number;
  newIsCompositionVerified: boolean;
  preserveAgreement?: boolean;
  newRentAmount: number; moveDate: Date; actualMovedBags: number;
  totalMovedBags: number; totalMovedSmall: number; totalMovedBig: number; repackVariance: number;
  repackHamaliCharge: number; repackHamaliBags: number; repackHamaliRate: number;
  lockTargetHamaliRate?: number; lockTargetHamaliAmount?: number; effectiveTargetRentType?: string | null;
  repackFallbackRates?: { smallRate: number; bigRate: number } | null;
  oldBagsBillAmount?: number;
  movementId?: string;
  finalCarriedRent: number; totalSourcePendingRent: number; sourceSummaries: string[]; mergeInvoiceNumber: string;
  targetGrn: {
    remarks?: string | null; storageMark?: string | null; partyMark?: string | null;
    hamaliAmount?: number | null; hamaliRate?: number | null; bags?: number | null; rentType?: string | null;
    bagType?: string | null; bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null;
  };
  input: MergeGrnInput;
}

export function buildMergeTargetUpdates(params: BuildMergeTargetUpdatesParams): {
  targetNote: string;
  updatedTargetRemarks: string;
  targetUpdateFields: Record<string, unknown>;
} {
  const {
    destinationChamber, resultingBagType, newBags, newSmall, newBig, newIsCompositionVerified,
    newRentAmount, moveDate, actualMovedBags, totalMovedBags, totalMovedSmall, totalMovedBig,
    repackVariance, repackHamaliCharge, repackHamaliBags, repackHamaliRate,
    lockTargetHamaliRate, lockTargetHamaliAmount, effectiveTargetRentType, repackFallbackRates, oldBagsBillAmount = 0, movementId, finalCarriedRent,
    totalSourcePendingRent,
    sourceSummaries,
    mergeInvoiceNumber,
    targetGrn,
    input,
  } = params;

  const moveDateStr = moveDate.toISOString().split('T')[0];
  const varianceNote =
    repackVariance !== 0
      ? `; Variance from ${totalMovedBags} source bags: ${repackVariance > 0 ? `+${repackVariance}` : repackVariance} bags`
      : '';
  const repackedNote =
    input.repackedSmallBags != null
      ? ` (Repacked: ${totalMovedSmall} S + ${totalMovedBig} B = ${actualMovedBags} bags${varianceNote})`
      : '';
  const repackHamaliNote =
    repackHamaliCharge > 0
      ? `. Repacking Hamali: ₹${repackHamaliCharge} (${repackHamaliBags} bags @ ₹${repackHamaliRate}/bag)`
      : '';
  const categoryNote =
    input.sourceBagCategory != null && isHybridBagCategory(input.sourceBagCategory)
      ? ` (Confirmed Hybrid: ${actualMovedBags} bags${varianceNote})`
      : '';
  const carriedRentNote = finalCarriedRent > 0 ? `. Additional rent: ₹${finalCarriedRent}` : '';
  const sourceBillsNote =
    totalSourcePendingRent > 0
      ? `. Source pending rent: ₹${totalSourcePendingRent} kept as separate pending bills`
      : '';
  const activeSubNote = '. Active subscription continued for consolidated stock';
  const inwardHistoryNote = `. Consolidated stock movement date: ${moveDateStr}`;
  const invoiceRef = mergeInvoiceNumber ? ` (#${mergeInvoiceNumber})` : '';

  const targetNote = `[MERGE RECEIVED on ${moveDateStr}${invoiceRef}: +${actualMovedBags} bags${repackedNote}${repackHamaliNote}${categoryNote} from ${sourceSummaries.join('; ')}${carriedRentNote}${sourceBillsNote}${activeSubNote}${inwardHistoryNote}. Reason: ${input.remarks.trim()}]`;
  const updatedTargetRemarks = appendGrnRemarks(targetGrn.remarks, targetNote);

  const isHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const targetUpdateFields: Record<string, unknown> = {
    chamber: destinationChamber,
    bagType: resultingBagType,
    bags: newBags,
    smallBags: isHybrid ? 0 : newSmall,
    bigBags: isHybrid ? 0 : newBig,
    isCompositionVerified: newIsCompositionVerified,
    rentAmount: newRentAmount,
    mergedAt: moveDate,
    remarks: updatedTargetRemarks,
    updatedAt: new Date(),
  };

  const hasExplicitRepackCounts = Boolean(
    input.isRepackSelected &&
    (input.repackedSmallBags != null || input.repackedBigBags != null || input.repackedBagCount != null || input.sourceQuantity != null),
  );
  if (hasExplicitRepackCounts) {
    if (!newRentAmount) targetUpdateFields.hamaliAmount = 0;
    if (movementId) targetUpdateFields.activeMovementId = movementId;
    if (repackHamaliRate >= 0) targetUpdateFields.activeHamaliRate = repackHamaliRate;
    if (lockTargetHamaliRate != null && targetGrn.hamaliRate == null) targetUpdateFields.hamaliRate = lockTargetHamaliRate;
  } else if (oldBagsBillAmount > 0 || (targetGrn.hamaliAmount == null && lockTargetHamaliAmount == null && lockTargetHamaliRate != null)) {
    targetUpdateFields.activeHamaliRate = lockTargetHamaliRate;
  } else if (lockTargetHamaliAmount != null && targetGrn.hamaliAmount == null) {
    targetUpdateFields.hamaliAmount = lockTargetHamaliAmount;
    if (lockTargetHamaliRate != null) targetUpdateFields.hamaliRate = lockTargetHamaliRate;
  }

  const targetHasRates = targetGrn.bagPrice != null || targetGrn.smallBagPrice != null || targetGrn.bigBagPrice != null;
  if (input.isRepackSelected && isHybrid) {
    const activeRentType = effectiveTargetRentType ?? targetGrn.rentType;
    const sPrice = input.repackSeasonalBagPrice ?? input.repackBagPrice;
    const mPrice = input.repackMonthlyBagPrice ?? input.repackBagPrice;
    const hybridRate = activeRentType === 'Monthly' ? (mPrice ?? sPrice) : (sPrice ?? mPrice);
    if (typeof hybridRate === 'number' && hybridRate > 0) {
      targetUpdateFields.bagPrice = hybridRate;
      const effS = typeof sPrice === 'number' && sPrice > 0 ? sPrice : hybridRate;
      const effM = typeof mPrice === 'number' && mPrice > 0 ? mPrice : hybridRate;
      targetUpdateFields.smallBagPrice = effS;
      targetUpdateFields.bigBagPrice = effM;
    }
  } else if (!input.isRepackSelected && isHybrid && !isHybridBagCategory(targetGrn.bagType) && (!targetHasRates || input.targetBagType === 'Hybrid' || isHybridBagCategory(input.targetBagCategory))) {
    const activeRentType = effectiveTargetRentType ?? targetGrn.rentType;
    const sPrice = input.targetSeasonalBagPrice ?? input.targetBagPrice;
    const mPrice = input.targetMonthlyBagPrice ?? input.targetBagPrice;
    const hybridRate = activeRentType === 'Monthly' ? (mPrice ?? sPrice) : (sPrice ?? mPrice);
    if (typeof hybridRate === 'number' && hybridRate > 0) targetUpdateFields.bagPrice = hybridRate;
    if (typeof sPrice === 'number' && sPrice > 0) targetUpdateFields.smallBagPrice = sPrice;
    if (typeof mPrice === 'number' && mPrice > 0) targetUpdateFields.bigBagPrice = mPrice;
  } else if (input.isRepackSelected && !isHybrid && repackFallbackRates && !targetHasRates) {
    targetUpdateFields.smallBagPrice = repackFallbackRates.smallRate;
    targetUpdateFields.bigBagPrice = repackFallbackRates.bigRate;
  }

  if (input.partyMark?.trim()) targetUpdateFields.partyMark = input.partyMark.trim();
  if (input.storageMark?.trim()) targetUpdateFields.storageMark = input.storageMark.trim();
  const combinedMarks = [input.storageMark?.trim() || targetGrn.storageMark, input.partyMark?.trim() || targetGrn.partyMark]
    .filter(Boolean)
    .join(' / ');
  if (combinedMarks && (input.partyMark?.trim() || input.storageMark?.trim())) {
    targetUpdateFields.marks = combinedMarks;
  }

  return { targetNote, updatedTargetRemarks, targetUpdateFields };
}

export interface FormatMergeSourceAuditNoteParams {
  targetGrnNumber: string;
  movementDate: Date;
  ledgerBalance: { total: number; smallBags: number; bigBags: number };
  rentResolution: {
    effectiveRentAmount: number;
    totalPaid: number;
    rentBal: { remainingBalance: number; paymentStatus: string };
  };
  customerName: string;
  remarks: string;
  resolvedBagType: string;
}

export function formatMergeSourceAuditNote(params: FormatMergeSourceAuditNoteParams): string {
  const { targetGrnNumber, movementDate, ledgerBalance, rentResolution, customerName, remarks, resolvedBagType } = params;
  const isHybrid = resolvedBagType === 'Hybrid' || isHybridBagCategory(resolvedBagType);
  const moveDateStr = movementDate.toISOString().split('T')[0];
  const compCleared = isHybrid
    ? `${ledgerBalance.total} bags cleared (Hybrid -${ledgerBalance.total})`
    : `${ledgerBalance.total} bags cleared (Small -${ledgerBalance.smallBags}, Big -${ledgerBalance.bigBags}, BagType: ${resolvedBagType})`;
  return `[MERGED into GRN ${targetGrnNumber} on ${moveDateStr}: ${compCleared}. Financial record preserved: Rent Obligation ₹${Math.max(rentResolution.effectiveRentAmount, rentResolution.totalPaid)}, Paid ₹${rentResolution.totalPaid}, Pending ₹${rentResolution.rentBal.remainingBalance} (Status: ${rentResolution.rentBal.paymentStatus}). Customer: ${customerName}. Reason: ${remarks.trim()}]`;
}

export interface FormatMergeSourceSummaryParams {
  grnNumber: string;
  inwardReceiptNumber: string;
  inwardDate: Date;
  customerName: string;
  ledgerBalance: { total: number; smallBags: number; bigBags: number };
  rentResolution: {
    effectiveRentAmount: number;
    totalPaid: number;
    rentBal: { remainingBalance: number; paymentStatus: string };
  };
  resolvedBagType: string;
}

export function formatMergeSourceSummary(params: FormatMergeSourceSummaryParams): string {
  const { grnNumber, inwardReceiptNumber, inwardDate, customerName, ledgerBalance, rentResolution, resolvedBagType } = params;
  const isHybrid = resolvedBagType === 'Hybrid' || isHybridBagCategory(resolvedBagType);
  const inwardDateStr = new Date(inwardDate).toISOString().split('T')[0];
  const bagDetail = isHybrid
    ? `Bags: ${ledgerBalance.total} [Hybrid -${ledgerBalance.total}]`
    : `Bags: ${ledgerBalance.total} [Small -${ledgerBalance.smallBags}, Big -${ledgerBalance.bigBags}]`;
  return `GRN ${grnNumber} (Receipt #${inwardReceiptNumber}, Date: ${inwardDateStr}, Customer: ${customerName}, ${bagDetail}, Rent: ₹${rentResolution.effectiveRentAmount}, Paid: ₹${rentResolution.totalPaid}, Balance: ₹${rentResolution.rentBal.remainingBalance}, Status: ${rentResolution.rentBal.paymentStatus})`;
}
