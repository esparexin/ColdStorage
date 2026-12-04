import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  isHybridBagCategory,
  resolveEffectiveGrnRentType,
  resolveInclusiveBillingBreakdown,
  resolveMergeExcludedPeriodKeys,
  resolveStoredCompositionVerified,
  seasonYearForInwardDate,
  toExcludedPeriodKeys,
  type BagType,
  type Grn,
  type InternalMovementRecord,
  type MergeGrnInput,
} from '@cold-storage/contracts';
import { GrnModel } from '../../database/models/grn.model.js';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { auditService } from '../audit/audit.service.js';
import { calculateGrnMonthlyOccupancyRent } from '../common/occupancy-rent.js';
import { computeExpectedDeliveryRent } from '../delivery/handlers/delivery-rent.helper.js';
import { rentExtensionRepository } from '../rent/rent-extension.repository.js';
import type { MergeSourceGrn } from './handlers/merge-grn.helper.js';

/** Verifies calendar-day date ordering and seasonal compatibility across merge target and sources. */
export function assertMergeDateAndSeasonCompatibility(
  movementDate: Date,
  targetGrn: { date: Date; grnNumber: string },
  sourceGrns: Array<{ date: Date; grnNumber: string }>,
): void {
  const moveDay = new Date(movementDate).toISOString().slice(0, 10);
  const targetDay = new Date(targetGrn.date).toISOString().slice(0, 10);
  if (moveDay < targetDay) {
    throw new Error(`Merge date cannot predate target GRN '${targetGrn.grnNumber}' receipt date`);
  }
  for (const s of sourceGrns) {
    const srcDay = new Date(s.date).toISOString().slice(0, 10);
    if (moveDay < srcDay) {
      throw new Error(`Merge date cannot predate source GRN '${s.grnNumber}' receipt date`);
    }
  }
  const targetSeason = seasonYearForInwardDate(targetGrn.date);
  for (const s of sourceGrns) {
    const srcSeason = seasonYearForInwardDate(s.date);
    if (srcSeason > targetSeason) {
      throw new Error(
        `Season incompatibility: cannot merge future Season ${srcSeason} lot '${s.grnNumber}' into Season ${targetSeason} target GRN '${targetGrn.grnNumber}'`,
      );
    }
  }
}

/** Computes and persists source effective rent adjustments before merge obligation resolution. */
export async function computeMergeSourceEffectiveRent(params: {
  facilityId: string;
  sourceGrn: MergeSourceGrn;
  targetGrnDate: Date;
  movementDate: Date;
  isHybrid: boolean;
  sourceBagCategory?: string | null;
  sourceQuantity?: number | null;
  sourceBagPrice?: number | null;
  sourceSeasonalBagPrice?: number | null;
  sourceMonthlyBagPrice?: number | null;
  confirmedSmallBags?: number | null;
  confirmedBigBags?: number | null;
  sourceHamaliRate?: number | null;
  sourceHamaliShare?: number | null;
  session: mongoose.ClientSession;
}): Promise<{
  effectiveRentAmount: number;
  effectiveSourceRentType: ReturnType<typeof resolveEffectiveGrnRentType>;
  extensions: Awaited<ReturnType<typeof rentExtensionRepository.findExtensionsByGrn>>;
}> {
  const { facilityId, sourceGrn, targetGrnDate, movementDate, isHybrid, session } = params;
  let effectiveRentAmount = sourceGrn.rentAmount ?? 0;
  const extensions = await rentExtensionRepository.findExtensionsByGrn(facilityId, sourceGrn.id, session);
  const excludedKeys = resolveMergeExcludedPeriodKeys({
    inwardDate: sourceGrn.date, movementDate, targetGrnDate, billedExtensionKeys: toExcludedPeriodKeys(extensions),
  });
  const effectiveSourceRentType = resolveEffectiveGrnRentType({
    rentType: sourceGrn.rentType, inwardDate: sourceGrn.date, asOfDate: movementDate,
  });
  if (effectiveSourceRentType === 'Monthly' && effectiveRentAmount === 0 && !isHybrid) {
    const occupancySummary = await calculateGrnMonthlyOccupancyRent(facilityId, sourceGrn.id, { asOfDate: movementDate });
    if (occupancySummary && occupancySummary.totalOccupancyCharge > 0) {
      const billing = resolveInclusiveBillingBreakdown({
        grossRentTotal: occupancySummary.totalOccupancyCharge,
        bags: 1,
        hamaliRate: params.sourceHamaliShare ?? 0,
        hasBilledStoragePeriod: true,
        isRatesInclusiveOfHamali: true,
      });
      effectiveRentAmount = billing.netStorageRent;
      await GrnModel.updateOne({ id: sourceGrn.id }, { $set: { rentAmount: effectiveRentAmount, updatedAt: new Date() } }, { session });
    }
  } else if (effectiveSourceRentType === 'Seasonal' || effectiveSourceRentType === 'Seasonal_3M' || isHybrid) {
    const diffSmall = sourceGrn.smallBagPrice ?? sourceGrn.bagPrice ?? 0;
    const diffBig = sourceGrn.bigBagPrice ?? sourceGrn.bagPrice ?? 0;
    const isSourceVerified = resolveStoredCompositionVerified({
      isCompositionVerified: sourceGrn.isCompositionVerified ?? null, bagType: sourceGrn.bagType,
      bags: sourceGrn.bags, smallBags: sourceGrn.smallBags, bigBags: sourceGrn.bigBags,
    });
    const unverifiedDifferential = !isHybrid && (sourceGrn.smallBagPrice != null || sourceGrn.bigBagPrice != null) &&
      diffSmall !== diffBig && sourceGrn.bagType !== 'S' && sourceGrn.bagType !== 'B' && !isSourceVerified;
    const hasConfirmedCounts = !isSourceVerified && params.confirmedSmallBags != null && params.confirmedBigBags != null;
    if (!unverifiedDifferential || hasConfirmedCounts) {
      const effectiveSmall = hasConfirmedCounts ? (params.confirmedSmallBags as number)
        : (sourceGrn.smallBags > 0 ? sourceGrn.smallBags : sourceGrn.bagType === 'S' ? sourceGrn.bags : 0);
      const effectiveBig = hasConfirmedCounts ? (params.confirmedBigBags as number)
        : (sourceGrn.bigBags > 0 ? sourceGrn.bigBags : (sourceGrn.bagType === 'B' || sourceGrn.bagType === 'S/B' || sourceGrn.bagType === 'S+B') ? sourceGrn.bags - effectiveSmall : 0);

      const { expectedRentCharge, hamaliIncludedInExpectedRent } = await computeExpectedDeliveryRent({
        grn: {
          id: sourceGrn.id, grnNumber: sourceGrn.grnNumber, date: sourceGrn.date, rentType: sourceGrn.rentType, commodityId: sourceGrn.commodityId,
          smallBagPrice: sourceGrn.smallBagPrice, bigBagPrice: sourceGrn.bigBagPrice, bagPrice: sourceGrn.bagPrice,
          hamaliRate: params.sourceHamaliRate ?? sourceGrn.hamaliRate,
        },
        withdrawal: { smallBags: effectiveSmall, bigBags: effectiveBig },
        quantity: isHybrid ? (params.sourceQuantity ?? sourceGrn.bags) : undefined,
        deliveryDate: movementDate, session, excludePeriodKeys: excludedKeys,
        bagCategory: params.sourceBagCategory, bagPrice: params.sourceBagPrice,
        seasonalBagPrice: params.sourceSeasonalBagPrice, monthlyBagPrice: params.sourceMonthlyBagPrice,
      });

      const billing = resolveInclusiveBillingBreakdown({
        grossRentTotal: expectedRentCharge,
        bags: 1,
        hamaliRate: params.sourceHamaliShare ?? 0,
        hasBilledStoragePeriod: expectedRentCharge > 0 && hamaliIncludedInExpectedRent,
        isRatesInclusiveOfHamali: hamaliIncludedInExpectedRent,
      });
      const resolvedBaseRent = billing.additionalHamaliAmount === 0 ? billing.netStorageRent : expectedRentCharge;

      if (resolvedBaseRent > effectiveRentAmount) {
        effectiveRentAmount = resolvedBaseRent;
        await GrnModel.updateOne(
          { id: sourceGrn.id },
          { $set: { rentAmount: effectiveRentAmount, updatedAt: new Date() } },
          { session },
        );
      }
    }
  }
  return { effectiveRentAmount, effectiveSourceRentType, extensions };
}

export interface CreateMergePutawayTransactionParams {
  facilityId: string; movementId: string; moveDate: Date;
  targetGrn: { id: string; grnNumber: string; chamber: string; commodityId: string; bagType?: BagType };
  resultingBagType: BagType; sourceGrns: Array<{ grnNumber: string }>;
  totalMovedSmall: number; totalMovedBig: number; remarks: string; userId: string;
  session: mongoose.ClientSession; isRepackSelected?: boolean; decantSmall?: number; decantBig?: number;
}

/** Inserts merge putaway (and optional decant) inventory ledger transactions inside the session. */
export async function createMergePutawayTransaction(params: CreateMergePutawayTransactionParams): Promise<void> {
  const { facilityId, movementId, targetGrn, resultingBagType, sourceGrns, totalMovedSmall, totalMovedBig, remarks, userId, session, isRepackSelected, decantSmall = 0, decantBig = 0 } = params;
  const txs: Array<Record<string, unknown>> = [];
  if (isRepackSelected && (decantSmall > 0 || decantBig > 0)) {
    txs.push({
      id: `tx-out-${randomUUID()}`, facilityId, grnId: targetGrn.id, grnNumber: targetGrn.grnNumber,
      chamber: targetGrn.chamber, commodityId: targetGrn.commodityId, bagType: targetGrn.bagType ?? resultingBagType,
      transactionType: 'OUTWARD_DELIVERY', smallQuantity: decantSmall, bigQuantity: decantBig,
      referenceType: 'DELIVERY', referenceId: movementId,
      notes: `Stock adjustment for repacking (Lot ${targetGrn.grnNumber})`, createdBy: userId, createdAt: new Date(),
    });
  }
  const isHybrid = isHybridBagCategory(resultingBagType) || resultingBagType === 'Hybrid';
  const putawayComp = isHybrid ? `Hybrid: ${totalMovedSmall + totalMovedBig}` : `Small: ${totalMovedSmall}, Big: ${totalMovedBig}`;
  const notes = isRepackSelected
    ? `Merged and repacked from GRNs ${sourceGrns.map((s) => s.grnNumber).join(', ')} (${putawayComp}): ${remarks.trim()}`
    : `Merged from GRNs ${sourceGrns.map((s) => s.grnNumber).join(', ')} (${putawayComp}): ${remarks.trim()}`;
  txs.push({
    id: `tx-in-${randomUUID()}`, facilityId, grnId: targetGrn.id, grnNumber: targetGrn.grnNumber,
    chamber: targetGrn.chamber, commodityId: targetGrn.commodityId, bagType: resultingBagType,
    transactionType: 'INWARD_PUTAWAY', smallQuantity: totalMovedSmall, bigQuantity: totalMovedBig,
    referenceType: 'PUT_AWAY', referenceId: movementId, notes, createdBy: userId, createdAt: new Date(),
  });
  await InventoryTransactionModel.create(txs, { session, ordered: true });
}

/** Looks up an existing idempotent merge movement and its surviving target GRN in session. */
export async function findIdempotentMerge(
  facilityId: string,
  idempotencyKey: string,
  session: mongoose.ClientSession,
): Promise<{ existingTarget: unknown; existingMovement: InternalMovementRecord } | null> {
  const existing = await InternalMovementModel.findOne(
    { facilityId: toEqId(facilityId), idempotencyKey: toEqId(idempotencyKey) }, null, { session },
  ).lean().exec();
  if (!existing) return null;
  const existingTarget = await GrnModel.findOne({ id: existing.targetGrnId, facilityId }, null, { session }).lean().exec();
  if (!existingTarget) return null;
  return { existingTarget, existingMovement: existing as unknown as InternalMovementRecord };
}

/** Writes the post-commit merge audit event matching Phase 10 audit schema. */
export async function logMergeAuditEvent(params: {
  userId: string; facilityId: string; targetEntity: Grn; movementRecord: InternalMovementRecord;
  previousStock: { targetStock: number; targetSmallBags: number; targetBigBags: number; totalSourceBags: number };
  finalCarriedRent: number; repackHamaliCharge: number; totalSourcePendingRent: number; input: MergeGrnInput;
}): Promise<void> {
  const { userId, facilityId, targetEntity, movementRecord, previousStock, finalCarriedRent, repackHamaliCharge, totalSourcePendingRent, input } = params;
  await auditService.log({
    eventType: 'INTERNAL_MOVEMENT_MERGE', severity: 'INFO', userId, facilityId,
    resource: 'grn', resourceId: targetEntity.id,
    details: {
      activityDate: movementRecord.movementDate instanceof Date
        ? movementRecord.movementDate.toISOString().split('T')[0]
        : String(movementRecord.movementDate).split('T')[0],
      targetGrnNumber: targetEntity.grnNumber, customerId: targetEntity.customerId, customerName: targetEntity.customerName,
      sourceGrnNumbers: movementRecord.sourceGrnNumbers, totalBagsMoved: movementRecord.totalBagsMoved,
      transactionType: 'MERGE', previousStock,
      confirmedBagComposition: { totalMovedBags: movementRecord.totalBagsMoved, smallBagsMoved: movementRecord.smallBagsMoved, bigBagsMoved: movementRecord.bigBagsMoved, category: movementRecord.sourceBagCategory ?? null },
      newStockComposition: { totalBags: targetEntity.bags, smallBags: targetEntity.smallBags, bigBags: targetEntity.bigBags, bagType: targetEntity.bagType },
      billReferences: { movementId: movementRecord.id, mergeInvoiceNumber: movementRecord.mergeInvoiceNumber, carriedRent: finalCarriedRent, repackHamaliCharge, sourcePendingRent: totalSourcePendingRent },
      smallBagsMoved: movementRecord.smallBagsMoved, bigBagsMoved: movementRecord.bigBagsMoved,
      isCompositionVerified: targetEntity.isCompositionVerified, repackVariance: movementRecord.repackVariance ?? 0,
      carriedRent: finalCarriedRent, repackHamaliCharge, newRentAmount: movementRecord.financialSnapshot.rentAmount,
      sourceBagCategory: movementRecord.sourceBagCategory ?? null, referenceWeight: input.referenceWeight ?? null, remarks: input.remarks,
    },
  });
}

/** Resolves whether target GRN and all merged source GRNs hold verified bag compositions. */
export function resolveMergeCompositionFlags(params: {
  targetGrn: { bagType: BagType; bags: number; smallBags: number; bigBags: number; isCompositionVerified?: boolean | null };
  sourceGrns: Array<Record<string, unknown>>;
  input: MergeGrnInput;
  explicitConfirmation: boolean;
}): { targetWasVerified: boolean; newIsCompositionVerified: boolean } {
  const { targetGrn, sourceGrns, input, explicitConfirmation } = params;
  const targetWasVerified = resolveStoredCompositionVerified({
    isCompositionVerified: (targetGrn as unknown as Record<string, unknown>).isCompositionVerified as boolean | null ?? null,
    bagType: targetGrn.bagType, bags: targetGrn.bags, smallBags: targetGrn.smallBags, bigBags: targetGrn.bigBags,
  });
  const allSourcesVerified = sourceGrns.every((s) =>
    resolveStoredCompositionVerified({
      isCompositionVerified: s.isCompositionVerified as boolean | null ?? null,
      bagType: s.bagType as never, bags: s.bags as number,
      smallBags: s.smallBags as number | null, bigBags: s.bigBags as number | null,
    }),
  );
  const targetConfirmed = (input.targetSmallBags != null && input.targetBigBags != null) ||
    isHybridBagCategory(input.targetBagCategory) || input.targetBagType === 'Hybrid';
  const newIsCompositionVerified = explicitConfirmation ? true : (targetWasVerified || targetConfirmed) && allSourcesVerified;
  return { targetWasVerified, newIsCompositionVerified };
}
