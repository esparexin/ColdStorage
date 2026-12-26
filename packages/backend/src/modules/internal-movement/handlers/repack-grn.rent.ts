import { randomUUID } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import {
  computeRepackedProspectiveRent, isHybridBagCategory, resolveEffectiveGrnRentType,
  resolveTotalRentObligation, validateRepackingInputs,
  type BagType, type Grn, type InternalMovementRecord, type RepackGrnInput,
} from '@cold-storage/contracts';
import { GrnModel, type GrnDoc } from '../../../database/models/grn.model.js';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { RentExtensionModel } from '../../../database/models/rent-extension.model.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { auditService } from '../../audit/audit.service.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { computeRentBalance, type RentBalance } from '../../common/rent-balance.js';
import type { HamaliCommodityConfig } from '../../common/hamali-resolution.js';
import { resolveCentralizedHybridRates, type ResolvedHybridRatesResult } from '../movement-historical-rent.helper.js';

export interface RecalculateRepackRentInput {
  grn: GrnDoc;
  originalIntakeBags?: number;
  previousTotalBags: number;
  actualRepackedBags: number;
  inSmall: number;
  inBig: number;
  movementDate: Date;
  fallbackRates?: { smallRate: number; bigRate: number } | null;
  repackBagPrice?: number | null;
  repackSeasonalBagPrice?: number | null;
  repackMonthlyBagPrice?: number | null;
}

/**
 * Resolves and validates physical repacking target composition via `@cold-storage/contracts` SSOT,
 * defaulting omitted counts cleanly to current ledger composition.
 */
export async function resolveAndValidateRepackComposition(params: {
  grn: GrnDoc; bal: { total: number; smallBags: number; bigBags: number }; resultingBagType: 'S/B' | 'Hybrid';
  input: RepackGrnInput; destinationChamber: string; asOfDate?: Date;
}): Promise<{ isHybrid: boolean; inSmall: number; inBig: number; actualRepackedBags: number; resolvedHybridRates?: ResolvedHybridRatesResult }> {
  const { grn, bal, resultingBagType, input, destinationChamber, asOfDate = new Date() } = params;
  const isHybrid = resultingBagType === 'Hybrid';
  const splitOk = grn.smallBags != null && grn.bigBags != null && grn.smallBags + grn.bigBags === bal.total;
  const inSmall = isHybrid ? 0 : (input.repackedSmallBags ?? (splitOk ? grn.smallBags! : bal.smallBags));
  const inBig = isHybrid ? 0 : (input.repackedBigBags ?? (splitOk ? grn.bigBags! : bal.bigBags));
  const actualRepackedBags = isHybrid ? (input.repackedQuantity ?? bal.total) : (inSmall + inBig);
  const resolvedHybridRates = isHybrid
    ? await resolveCentralizedHybridRates({
        commodityId: grn.commodityId, grn, asOfDate,
        explicitBagPrice: input.repackBagPrice, explicitSeasonalBagPrice: input.repackSeasonalBagPrice, explicitMonthlyBagPrice: input.repackMonthlyBagPrice,
      })
    : undefined;
  const err = validateRepackingInputs({
    isRepackSelected: true, bagType: resultingBagType, smallBags: isHybrid ? null : inSmall, bigBags: isHybrid ? null : inBig,
    quantity: isHybrid ? actualRepackedBags : null, bagPrice: resolvedHybridRates?.flatRate,
    seasonalBagPrice: resolvedHybridRates?.seasonalRate, monthlyBagPrice: resolvedHybridRates?.monthlyRate,
    destinationChamber, requireChamberWhenRepacking: true, requireHybridRates: true,
  });
  if (err) throw new Error(err);
  return { isHybrid, inSmall: isHybrid ? actualRepackedBags : inSmall, inBig: isHybrid ? 0 : inBig, actualRepackedBags, resolvedHybridRates };
}

/** Prospective subscription recalculation delegated to contracts SSOT (updates even from ₹0 when rates exist). */
export function updateRepackProspectiveRent(input: RecalculateRepackRentInput): void {
  const {
    grn, originalIntakeBags, previousTotalBags, actualRepackedBags, inSmall, inBig,
    movementDate, fallbackRates, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
  } = input;
  const effectiveRentType = resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate });
  const rateBasisBags = originalIntakeBags && originalIntakeBags > 0 ? originalIntakeBags : previousTotalBags;
  grn.rentAmount = computeRepackedProspectiveRent({
    rentType: effectiveRentType, resultingBagType: grn.bagType as BagType, newTotalBags: actualRepackedBags,
    newSmallBags: inSmall, newBigBags: inBig, previousRentAmount: grn.rentAmount, previousBagsForDerive: rateBasisBags,
    bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
    fallbackRates, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
  });
}

export async function snapshotRepackRentObligation(
  facilityId: string,
  grn: GrnDoc,
  _commodity: HamaliCommodityConfig | null | undefined,
  session: ClientSession,
): Promise<RentBalance> {
  const outwardInfo = await rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session);
  const extensions = await RentExtensionModel.find({ facilityId, grnId: grn.id }, null, { session }).lean().exec();
  const totalDue = resolveTotalRentObligation({
    rentType: grn.rentType, rentAmount: grn.rentAmount, outwardRentCharges: outwardInfo.total, outwardHamali: outwardInfo.outwardHamali, settlementHamali: outwardInfo.settlementHamali,
    transferCharges: outwardInfo.transferTotal, sortCharges: outwardInfo.sortTotal,
    mergeCharges: outwardInfo.mergeTotal, repackCharges: outwardInfo.repackTotal, extensionAmounts: extensions.map((e) => e.finalAmount),
  });
  const payments = await rentRepository.findPaymentsByGrnId(facilityId, grn.id, session);
  const totalPaid = payments.reduce((sum, p) => sum + p.amountPaid, 0);
  return computeRentBalance(totalDue, totalPaid);
}

export interface FormatRepackAuditRemarksParams {
  dateStr: string; previousBags: number; previousSmall: number; previousBig: number;
  previousBagType?: string | null; actualRepackedBags: number; repackedSmall: number;
  repackedBig: number; resultingBagType: string; repackVariance: number;
  sortingInvoiceNumber: string; repackChallanNumber?: string;
  totalServiceCharge: number; sortingLaborCharge: number; customRemarks: string;
}

export function formatRepackAuditRemarks(params: FormatRepackAuditRemarksParams): string {
  const {
    dateStr, previousBags, previousSmall, previousBig, previousBagType,
    actualRepackedBags, repackedSmall, repackedBig, resultingBagType, repackVariance,
    sortingInvoiceNumber, repackChallanNumber, totalServiceCharge, sortingLaborCharge, customRemarks,
  } = params;
  const isSourceHybrid = previousBagType === 'Hybrid' || isHybridBagCategory(previousBagType);
  const isTargetHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const outCompStr = isSourceHybrid
    ? `${previousBags} bags (Hybrid -${previousBags})`
    : `${previousBags} bags (Small -${previousSmall}, Big -${previousBig}, BagType: ${previousBagType || 'S/B'})`;
  const inCompStr = isTargetHybrid
    ? `${actualRepackedBags} bags (Hybrid -${actualRepackedBags})`
    : `${actualRepackedBags} bags (S: ${repackedSmall} • B: ${repackedBig}, BagType: ${resultingBagType})`;
  const variancePart = repackVariance !== 0 ? ` (Variance: ${repackVariance > 0 ? `+${repackVariance}` : repackVariance} bags)` : '';
  const billPart = repackChallanNumber ? ` | Bill #${repackChallanNumber}` : '';
  return `[SORTED & REPACKED on ${dateStr}: ${outCompStr} ➔ ${inCompStr}${variancePart} | Inv #${sortingInvoiceNumber}${billPart} | Service: ₹${totalServiceCharge} (Labor: ₹${sortingLaborCharge}) | ${customRemarks.trim()}]`;
}

export async function findIdempotentRepack(
  facilityId: string,
  idempotencyKey: string,
  session: ClientSession,
): Promise<{
  grn: Grn; movement: InternalMovementRecord; repackVariance: number;
  sortingLaborCharge: number; totalServiceCharge: number; sortingInvoiceNumber: string;
} | null> {
  const existing = await InternalMovementModel.findOne({ facilityId: toEqId(facilityId), idempotencyKey: toEqId(idempotencyKey) }, null, { session }).lean().exec();
  if (!existing) return null;
  const exGrn = await GrnModel.findOne({ id: existing.targetGrnId, facilityId }, null, { session }).lean().exec();
  if (!exGrn) return null;
  const sortingLaborCharge = existing.sortingLaborCharge ?? existing.hamaliCharge ?? 0;
  return {
    grn: toGrnEntity(exGrn),
    movement: { ...existing, movementDate: new Date(existing.movementDate), createdAt: new Date(existing.createdAt) } as InternalMovementRecord,
    repackVariance: existing.repackVariance ?? 0,
    sortingLaborCharge,
    totalServiceCharge: existing.totalServiceCharge ?? sortingLaborCharge,
    sortingInvoiceNumber: existing.sortingInvoiceNumber ?? '',
  };
}

export async function createRepackLedgerTransactions(params: {
  facilityId: string; grn: { id: string; grnNumber: string; chamber: string; commodityId: string; bagType: string };
  movementId: string; destinationChamber: string; resultingBagType: string; isHybrid: boolean;
  balTotal: number; outSmall: number; outBig: number; outHybrid?: number; outUnclassified?: number;
  inSmall: number; inBig: number; actualRepackedBags: number;
  userId: string; movementDate: Date; session: ClientSession;
}): Promise<void> {
  const { facilityId, grn, movementId, destinationChamber, resultingBagType, isHybrid, balTotal, outSmall, outBig, outHybrid = 0, outUnclassified = 0, inSmall, inBig, actualRepackedBags, userId, movementDate, session } = params;
  const isSourceHybrid = grn.bagType === 'Hybrid' || isHybridBagCategory(grn.bagType);
  const outTxComp = isSourceHybrid ? `Hybrid -${balTotal}` : `Small -${outSmall}, Big -${outBig}`;
  const inTxComp = isHybrid ? `Hybrid -${actualRepackedBags}` : `Small -${inSmall}, Big -${inBig}`;
  await InventoryTransactionModel.create([
    { id: `tx-out-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber, chamber: grn.chamber, commodityId: grn.commodityId, bagType: grn.bagType, transactionType: 'OUTWARD_DELIVERY', smallQuantity: outSmall, bigQuantity: outBig, hybridQuantity: outHybrid, unclassifiedQuantity: outUnclassified, referenceType: 'DELIVERY', referenceId: movementId, notes: `Stock adjustment for repacking out (Lot ${grn.grnNumber}, ${outTxComp})`, createdBy: userId, createdAt: movementDate },
    { id: `tx-in-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber, chamber: destinationChamber, commodityId: grn.commodityId, bagType: resultingBagType, transactionType: 'INWARD_PUTAWAY', smallQuantity: isHybrid ? 0 : inSmall, bigQuantity: isHybrid ? 0 : inBig, hybridQuantity: isHybrid ? actualRepackedBags : 0, unclassifiedQuantity: 0, referenceType: 'PUT_AWAY', referenceId: movementId, notes: `Repacked stock putaway (Lot ${grn.grnNumber}, ${inTxComp})`, createdBy: userId, createdAt: movementDate },
  ], { session, ordered: true });
}

export async function logRepackAuditEvent(params: {
  userId: string; facilityId: string; resultGrn: Grn; resultMovement: InternalMovementRecord;
  previousStock: { total: number; smallBags: number; bigBags: number }; input: RepackGrnInput;
  sortingInvoiceNumber: string; repackDeliveryId?: string; repackChallanNumber?: string;
  totalServiceCharge: number; sortingLaborCharge: number; repackVariance: number;
}): Promise<void> {
  const {
    userId, facilityId, resultGrn, resultMovement, previousStock, input,
    sortingInvoiceNumber, repackDeliveryId, repackChallanNumber, totalServiceCharge, sortingLaborCharge, repackVariance,
  } = params;
  await auditService.log({
    eventType: 'INTERNAL_MOVEMENT_REPACK', severity: 'INFO', userId, facilityId, resource: 'grn', resourceId: resultGrn.id,
    details: {
      grnNumber: resultGrn.grnNumber, transactionType: 'REPACK', previousStock,
      confirmedBagComposition: { resultingBagType: input.resultingBagType, repackedSmallBags: input.repackedSmallBags ?? null, repackedBigBags: input.repackedBigBags ?? null, repackedQuantity: input.repackedQuantity ?? null },
      newStockComposition: { totalBags: resultGrn.bags, smallBags: resultMovement.smallBagsMoved, bigBags: resultMovement.bigBagsMoved, bagType: input.resultingBagType },
      billReferences: { sortingInvoiceNumber, repackDeliveryId: repackDeliveryId ?? null, repackChallanNumber: repackChallanNumber ?? null, totalServiceCharge, sortingLaborCharge, movementId: resultMovement.id },
      destinationChamber: resultGrn.chamber, resultingBagType: input.resultingBagType, repackedBags: resultGrn.bags, repackVariance, totalBagsWeight: resultGrn.totalBagsWeight,
    },
  });
}
