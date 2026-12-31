import { randomUUID } from 'node:crypto';
import {
  hasCompletedStorage, isHybridBagCategory, resolveMergeParticipantBagFamily, resolveMergedBagType,
  type BagType, type Grn, type InternalMovementRecord, type MergeGrnInput, type RentPayment,
} from '@cold-storage/contracts';
import { resolveSettledThroughDate } from '../movement-historical-rent.helper.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { counterService } from '../../common/counter.service.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { resolveMovementObligation } from './resolve-movement-obligation.js';
import { computeRentBalance } from '../../common/rent-balance.js';
import { readLedgerBalance } from '../../inventory/ledger-balance.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { validateProspectiveMergeMove, prepareMergeSource, processMergeSource } from './merge-source-move.helper.js';
import { runInTransaction } from '../../common/mongo-retry.helper.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { createMergePutawayTransaction, createMergeMovementRecord, resolveMergeTargetRentAmount } from './merge-grn-movement.helper.js';
import { buildMergeTargetUpdates } from './merge-grn-remarks.helper.js';
import { finalizeTargetCompletedMergePeriods } from './merge-target-settlement.helper.js';
import { resolveMergeRepackHamali } from './merge-repack-hamali.helper.js';
import { findMergeReplayPayments } from './merge-source-settlement-bill.helper.js';
import { createTargetOldBagsBill } from '../target-prior-stock-bill.helper.js';
import { assertDateNotBeforeGrnReceipts, validateOperationalDate } from '../../common/operational-date.helper.js';
import { findIdempotentMerge, logMergeAuditEvent, resolveMergeCompositionFlags } from '../merge-persistence.helper.js';
export async function mergeGrn(
  facilityId: string,
  input: MergeGrnInput,
  userId: string,
): Promise<{ targetGrn: Grn; movement: InternalMovementRecord; payment?: RentPayment; payments?: RentPayment[] }> {
  if (input.sourceGrnIds.includes(input.targetGrnId)) throw new Error('Target GRN cannot be included in source GRNs list');
  if (new Set(input.sourceGrnIds).size !== input.sourceGrnIds.length) throw new Error('Duplicate source GRN IDs are not allowed');
  const {
    resultTargetDoc, resultMovementDoc, resultPaymentDocs, finalCarriedRent, repackHamaliCharge, totalSourcePendingRent, idempotentHit, previousStock,
  } = await runInTransaction(
    async (session) => {
      if (input.idempotencyKey) {
        const hit = await findIdempotentMerge(facilityId, input.idempotencyKey, session);
        if (hit) {
          const replayPayments = await findMergeReplayPayments(facilityId, hit.existingMovement, session);
          return {
            resultTargetDoc: hit.existingTarget as unknown,
            resultMovementDoc: hit.existingMovement as unknown,
            resultPaymentDocs: replayPayments,
            finalCarriedRent: 0, repackHamaliCharge: hit.existingMovement.hamaliCharge ?? 0, totalSourcePendingRent: 0,
            idempotentHit: true,
            previousStock: { targetStock: 0, targetSmallBags: 0, targetBigBags: 0, totalSourceBags: 0 },
          };
        }
      }
      const targetGrn = await GrnModel.findOneAndUpdate(
        { id: toEqId(input.targetGrnId), facilityId: toEqId(facilityId) },
        { $set: { updatedAt: new Date() } },
        { session, new: true },
      ).lean().exec();
      if (!targetGrn) throw new Error(`Target GRN '${input.targetGrnId}' not found in facility '${facilityId}'`);
      if (targetGrn.status === 'CLOSED') throw new Error(`Cannot merge into CLOSED GRN '${targetGrn.grnNumber}'`);
      if (targetGrn.loanStatus === 'TAKEN') throw new Error(`Target GRN '${targetGrn.grnNumber}' has an active loan hold`);
      const targetBal = await readLedgerBalance(facilityId, targetGrn.id, session);
      if (targetBal.total <= 0) throw new Error(`Cannot merge into Target GRN '${targetGrn.grnNumber}' with zero remaining stock`);
      const prevStock = { targetStock: targetBal.total, targetSmallBags: targetBal.smallBags, targetBigBags: targetBal.bigBags, totalSourceBags: 0 };
      const rawSourceGrns = await GrnModel.find({ id: { $in: input.sourceGrnIds }, facilityId }, null, { session }).lean().exec();
      const sourceById = new Map(rawSourceGrns.map((s) => [s.id, s]));
      const sourceGrns = input.sourceGrnIds
        .map((id) => sourceById.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s));
      if (sourceGrns.length !== input.sourceGrnIds.length) {
        throw new Error('One or more source GRNs were not found in this facility');
      }
      const movementId = `mov-${randomUUID()}`;
      let totalMovedBags = 0, totalMovedSmall = 0, totalMovedBig = 0, txSourcePendingRent = 0;
      const txPaymentDocs: RentPayment[] = [];
      const sourceSummaries: string[] = [];
      const moveDate = validateOperationalDate(input.movementDate, { label: 'Merge' });
      assertDateNotBeforeGrnReceipts(moveDate, [targetGrn, ...sourceGrns], 'Merge');
      const { smallMoved, bigMoved, actualMovedBags, repackVariance, explicitConfirmation } = await validateProspectiveMergeMove({
        facilityId, targetGrn, sourceGrns, input, moveDate, session,
      });
      let remainingPaymentPool = input.sourcePaymentAmount ?? 0;
      totalMovedSmall = smallMoved; totalMovedBig = bigMoved;
      const targetSettlement = await finalizeTargetCompletedMergePeriods({
        facilityId, targetGrn, input, moveDate, userId, session,
        confirmedSmallBags: input.targetSmallBags ?? prevStock.targetSmallBags,
        confirmedBigBags: input.targetBigBags ?? prevStock.targetBigBags,
        confirmedTotalBags: input.targetSmallBags != null && input.targetBigBags != null ? input.targetSmallBags + input.targetBigBags : prevStock.targetStock,
      });
      const repackHamali = await resolveMergeRepackHamali({
        movementDate: moveDate, commodityId: targetGrn.commodityId, targetHamaliRate: targetGrn.activeHamaliRate ?? targetGrn.hamaliRate,
        isRepackSelected: input.isRepackSelected, hamaliGenerationMode: input.hamaliGenerationMode,
        repackedSmallBags: input.repackedSmallBags, repackedBigBags: input.repackedBigBags,
        repackedBagCount: input.repackedBagCount, totalMovedBags: actualMovedBags, session,
      });
      const destinationChamber = input.destinationChamber?.trim() || targetGrn.chamber;
      const isRepacked = Boolean(input.isRepackSelected && (
        isHybridBagCategory(input.sourceBagCategory) || isHybridBagCategory(input.sourceBagType) ||
        isHybridBagCategory(input.targetBagCategory) || isHybridBagCategory(input.targetBagType)
      ));
      const plans = [];
      for (const s of sourceGrns) {
        const plan = await prepareMergeSource({
          facilityId, sourceGrn: s, targetGrn, input, movementId, moveDate, userId, session,
          allocatedPayment: remainingPaymentPool,
        });
        remainingPaymentPool = Math.max(0, Number((remainingPaymentPool - plan.rentResolution.paidAmount).toFixed(2)));
        txSourcePendingRent += plan.rentResolution.rentBal.remainingBalance;
        totalMovedBags += plan.ledgerBalance.total;
        plans.push(plan);
      }
      for (const plan of plans) {
        const step = await processMergeSource(plan, input);
        sourceSummaries.push(step.summary);
        if (step.paymentDoc) txPaymentDocs.push(step.paymentDoc);
      }
      prevStock.totalSourceBags = totalMovedBags;
      if (remainingPaymentPool > 0.01) throw new Error(`Requested payment ₹${input.sourcePaymentAmount} exceeds total remaining rent balance across source GRNs`);
      const { targetWasVerified, newIsCompositionVerified } = resolveMergeCompositionFlags({ targetGrn, sourceGrns: sourceGrns as unknown as Record<string, unknown>[], input, explicitConfirmation });
      await createTargetOldBagsBill({ facilityId, targetGrn, moveDate, movementId, oldBagsBill: targetSettlement.oldBagsBill, mergeSettlement: !input.isRepackSelected || (targetSettlement.oldBagsBill?.amount ?? 0) > 0, userId, session });
      const finalCarriedRent = 0;
      const baseTSmall = input.targetSmallBags != null ? input.targetSmallBags : (targetWasVerified ? prevStock.targetSmallBags : prevStock.targetStock);
      const baseTBig = input.targetBigBags != null ? input.targetBigBags : (targetWasVerified ? prevStock.targetBigBags : 0);
      const hasExplicitRepackCounts = input.isRepackSelected && (
        input.repackedSmallBags != null || input.repackedBigBags != null || input.repackedBagCount != null || input.sourceQuantity != null
      );
      const newBags = hasExplicitRepackCounts ? actualMovedBags : prevStock.targetStock + actualMovedBags;
      const newSmall = hasExplicitRepackCounts ? totalMovedSmall : baseTSmall + totalMovedSmall;
      const newBig = hasExplicitRepackCounts ? totalMovedBig : baseTBig + totalMovedBig;
      const effSrc = (s: (typeof sourceGrns)[number]) => resolveMergeParticipantBagFamily({ storedBagType: s.bagType, confirmedBagType: input.sourceConfirmations?.[s.id]?.bagType ?? (sourceGrns.length === 1 ? input.sourceBagType : null), confirmedCategory: input.sourceConfirmations?.[s.id]?.category ?? (sourceGrns.length === 1 ? input.sourceBagCategory : null) }) === 'Hybrid' ? 'Hybrid' : s.bagType;
      const effectiveSourceBagTypes: BagType[] = isRepacked ? ['Hybrid'] : sourceGrns.map(effSrc);
      const targetEffectiveBagType = input.targetBagType === 'Hybrid' || isHybridBagCategory(input.targetBagCategory) ? 'Hybrid' : targetGrn.bagType;
      const resultingBagType = isRepacked ? 'Hybrid' : resolveMergedBagType({ targetBagType: targetEffectiveBagType, sourceBagTypes: effectiveSourceBagTypes, newSmallBags: newSmall, newBigBags: newBig });
      const hybridInput = isHybridBagCategory(resultingBagType) && input.isRepackSelected
        ? { ...input, repackBagPrice: input.repackBagPrice ?? input.sourceBagPrice, repackSeasonalBagPrice: input.repackSeasonalBagPrice ?? input.sourceSeasonalBagPrice, repackMonthlyBagPrice: input.repackMonthlyBagPrice ?? input.sourceMonthlyBagPrice } : input;
      const preserveTargetRates = !input.isRepackSelected && (targetGrn.bagPrice != null || targetGrn.smallBagPrice != null || targetGrn.bigBagPrice != null);
      const newRentAmount = await resolveMergeTargetRentAmount({ moveDate, session,
        isRepackSelected: input.isRepackSelected, actualMovedBags: newBags, resultingBagType,
        newSmall, newBig, targetGrn, finalCarriedRent,
        effectiveTargetRentType: targetSettlement.effectiveTargetRentType, fallbackRates: targetSettlement.repackFallbackRates,
        repackBagPrice: preserveTargetRates ? undefined : (hybridInput.repackBagPrice ?? input.targetBagPrice),
        repackSeasonalBagPrice: preserveTargetRates ? undefined : (hybridInput.repackSeasonalBagPrice ?? input.targetSeasonalBagPrice),
        repackMonthlyBagPrice: preserveTargetRates ? undefined : (hybridInput.repackMonthlyBagPrice ?? input.targetMonthlyBagPrice),
        hamaliRate: input.isRepackSelected ? repackHamali.repackHamaliRate : targetSettlement.effectiveTargetHamaliRate,
      });
      await createMergePutawayTransaction({
        facilityId, movementId, moveDate, targetGrn: { ...targetGrn, chamber: destinationChamber },
        resultingBagType, sourceGrns, totalMovedSmall, totalMovedBig, remarks: input.remarks, userId, session,
        isRepackSelected: input.isRepackSelected,
        decantSmall: input.isRepackSelected ? prevStock.targetSmallBags : undefined,
        decantBig: input.isRepackSelected ? prevStock.targetBigBags : undefined,
        decantHybrid: input.isRepackSelected ? targetBal.hybridBags : undefined,
        decantUnclassified: input.isRepackSelected ? targetBal.unclassifiedBags : undefined,
      });

      const mergeInvoiceNumber = await counterService.generateMergeInvoiceNumber(facilityId, moveDate, session);

      const { targetUpdateFields } = buildMergeTargetUpdates({
        destinationChamber, resultingBagType, newBags, newSmall, newBig, newIsCompositionVerified,
        newRentAmount: targetGrn.rentAmount, moveDate, actualMovedBags, totalMovedBags, totalMovedSmall, totalMovedBig, repackVariance,
        repackHamaliCharge: repackHamali.repackHamaliCharge, repackHamaliBags: repackHamali.repackHamaliBags, repackHamaliRate: repackHamali.repackHamaliRate,
        lockTargetHamaliRate: targetSettlement.effectiveTargetHamaliRate,
        effectiveTargetRentType: targetSettlement.effectiveTargetRentType, repackFallbackRates: targetSettlement.repackFallbackRates,
        oldBagsBillAmount: targetSettlement.oldBagsBill?.amount ?? 0, movementId,
        finalCarriedRent, totalSourcePendingRent: txSourcePendingRent, sourceSummaries, mergeInvoiceNumber, targetGrn, input: hybridInput,
      });
      const settledThrough = resolveSettledThroughDate({
        effectiveRentType: targetSettlement.effectiveTargetRentType, inwardDate: targetGrn.date, movementDate: moveDate,
        currentCompletedRentThrough: targetGrn.completedRentThrough,
        settled: Boolean(targetSettlement.oldBagsBill && targetSettlement.oldBagsBill.amount > 0) || ((targetGrn.rentAmount ?? 0) > 0 && hasCompletedStorage({
          effectiveRentType: targetSettlement.effectiveTargetRentType, inwardDate: targetGrn.date, movementDate: moveDate, completedRentThrough: targetGrn.completedRentThrough,
        })),
      });
      if (newRentAmount != null) targetUpdateFields.activeNetRent = newRentAmount;
      if (settledThrough) targetUpdateFields.completedRentThrough = settledThrough;
      const updatedTarget = await GrnModel.findOneAndUpdate({ id: targetGrn.id }, { $set: targetUpdateFields }, { session, new: true }).lean().exec();
      const targetPaid = (await rentRepository.findPaymentsByGrnId(facilityId, targetGrn.id, session)).reduce((sum, p) => sum + p.amountPaid, 0);
      const target = { id: targetGrn.id, rentAmount: targetGrn.rentAmount, rentType: targetSettlement.effectiveTargetRentType, hamaliShare: targetGrn.hamaliAmount ?? 0 };
      const targetTotalDue = await resolveMovementObligation(facilityId, target, session);
      const targetRentBal = computeRentBalance(targetTotalDue, targetPaid);
      const movementDoc = await createMergeMovementRecord({
        facilityId, movementId, moveDate, targetGrn, sourceGrns, totalMovedBags: actualMovedBags, totalMovedSmall, totalMovedBig,
        newRentAmount: targetTotalDue, targetPaid, targetRentBal, hamaliBags: repackHamali.repackHamaliBags, hamaliRate: repackHamali.repackHamaliRate,
        hamaliCharge: repackHamali.repackHamaliCharge, hamaliGenerationMode: repackHamali.hamaliGenerationMode, repackVariance, repackSourceBags: totalMovedBags, mergeInvoiceNumber,
        carriedRentAmount: finalCarriedRent, input, userId, session, idempotencyKey: input.idempotencyKey ?? null,
      });
      return {
        resultTargetDoc: updatedTarget as unknown, resultMovementDoc: movementDoc as unknown,
        resultPaymentDocs: txPaymentDocs, finalCarriedRent,
        repackHamaliCharge: repackHamali.repackHamaliCharge, totalSourcePendingRent: txSourcePendingRent,
        idempotentHit: false, previousStock: prevStock,
      };
    },
    { retry: true },
  );

  const movementRecord = resultMovementDoc as InternalMovementRecord;
  const targetEntity = toGrnEntity(resultTargetDoc as import('../../../database/models/grn.model.js').GrnDoc);

  if (!idempotentHit) await logMergeAuditEvent({ userId, facilityId, targetEntity, movementRecord, previousStock, finalCarriedRent, repackHamaliCharge, totalSourcePendingRent, input });

  return { targetGrn: targetEntity, movement: movementRecord, payment: resultPaymentDocs[0], ...(resultPaymentDocs.length > 0 ? { payments: resultPaymentDocs } : {}) };
}
