import mongoose from 'mongoose';
import {
  computeRepackedProspectiveRent, isHybridBagCategory,
  type BagType, type MergeGrnInput, type RentType,
} from '@cold-storage/contracts';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import type { RentBalance } from '../../common/rent-balance.js';

export { createMergePutawayTransaction, type CreateMergePutawayTransactionParams } from '../merge-persistence.helper.js';

export interface ResolveMergeTargetRentAmountParams {
  isRepackSelected?: boolean;
  actualMovedBags: number;
  resultingBagType: BagType;
  newSmall: number;
  newBig: number;
  targetGrn: {
    rentType: RentType;
    rentAmount: number;
    bagPrice?: number | null;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
  };
  effectiveTargetRentType?: RentType;
  fallbackRates?: { smallRate: number; bigRate: number } | null;
  finalCarriedRent: number;
  repackBagPrice?: number | null;
  repackSeasonalBagPrice?: number | null;
  repackMonthlyBagPrice?: number | null;
  hamaliRate?: number | null;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  priorActiveDeliveredRent?: number | null;
}

export function resolveMergeTargetRentAmount(params: ResolveMergeTargetRentAmountParams): number {
  const {
    isRepackSelected, actualMovedBags, resultingBagType, newSmall, newBig, targetGrn,
    effectiveTargetRentType, fallbackRates, finalCarriedRent, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
    hamaliRate, hamaliGenerationMode, priorActiveDeliveredRent,
  } = params;
  if (!isRepackSelected) {
    return Number((targetGrn.rentAmount + finalCarriedRent).toFixed(2));
  }
  const repackedRent = computeRepackedProspectiveRent({
    rentType: effectiveTargetRentType ?? targetGrn.rentType,
    resultingBagType,
    newTotalBags: actualMovedBags,
    newSmallBags: newSmall,
    newBigBags: newBig,
    previousRentAmount: targetGrn.rentAmount,
    bagPrice: targetGrn.bagPrice,
    smallBagPrice: targetGrn.smallBagPrice,
    bigBagPrice: targetGrn.bigBagPrice,
    fallbackRates,
    repackBagPrice,
    repackSeasonalBagPrice,
    repackMonthlyBagPrice,
    hamaliRate,
    hamaliGenerationMode,
    priorActiveDeliveredRent,
  });
  return Number((repackedRent + finalCarriedRent).toFixed(2));
}

export interface CreateMergeMovementRecordParams {
  facilityId: string;
  movementId: string;
  moveDate: Date;
  targetGrn: { id: string; grnNumber: string };
  sourceGrns: Array<{ id: string; grnNumber: string }>;
  totalMovedBags: number;
  totalMovedSmall: number;
  totalMovedBig: number;
  newRentAmount: number;
  targetPaid: number;
  targetRentBal: RentBalance;
  hamaliBags?: number;
  hamaliRate?: number;
  hamaliCharge?: number;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  repackVariance?: number;
  repackSourceBags?: number;
  mergeInvoiceNumber?: string | null;
  carriedRentAmount?: number;
  input: MergeGrnInput;
  userId: string;
  session: mongoose.ClientSession;
  idempotencyKey?: string | null;
}

export async function createMergeMovementRecord(
  params: CreateMergeMovementRecordParams,
): Promise<unknown> {
  const {
    facilityId,
    movementId,
    moveDate,
    targetGrn,
    sourceGrns,
    totalMovedBags,
    totalMovedSmall,
    totalMovedBig,
    newRentAmount,
    targetPaid,
    targetRentBal,
    hamaliBags = 0,
    hamaliRate = 0,
    hamaliCharge = 0,
    hamaliGenerationMode = null,
    repackVariance = 0,
    repackSourceBags,
    mergeInvoiceNumber = null,
    carriedRentAmount = 0,
    input,
    userId,
    session,
    idempotencyKey = null,
  } = params;

  const movementDocs = await InternalMovementModel.create(
    [
      {
        id: movementId,
        facilityId,
        movementType: 'MERGE',
        movementDate: moveDate,
        targetGrnId: targetGrn.id,
        targetGrnNumber: targetGrn.grnNumber,
        mergeInvoiceNumber,
        carriedRentAmount,
        sourceGrnIds: sourceGrns.map((s) => s.id),
        sourceGrnNumbers: sourceGrns.map((s) => s.grnNumber),
        totalBagsMoved: totalMovedBags,
        smallBagsMoved: totalMovedSmall,
        bigBagsMoved: totalMovedBig,
        sourceBagType: input.sourceBagType ?? (input.sourceBagCategory && isHybridBagCategory(input.sourceBagCategory) ? 'Hybrid' : null),
        sourceBagCategory: input.sourceBagCategory ?? null,
        sourceQuantity: input.sourceQuantity ?? null,
        sourceBagPrice: input.sourceBagPrice ?? null,
        sourceSeasonalBagPrice: input.sourceSeasonalBagPrice ?? null,
        sourceMonthlyBagPrice: input.sourceMonthlyBagPrice ?? null,
        repackVariance,
        repackSourceBags,
        ...(hamaliCharge > 0 || hamaliGenerationMode != null
          ? {
              hamaliBags,
              hamaliRate,
              hamaliCharge,
              ...(hamaliGenerationMode != null ? { hamaliGenerationMode } : {}),
            }
          : {}),
        referenceWeight: input.referenceWeight ?? null,
        idempotencyKey,
        financialSnapshot: {
          rentAmount: newRentAmount,
          totalPaid: targetPaid,
          remainingBalance: targetRentBal.remainingBalance,
          paymentStatus: targetRentBal.paymentStatus,
          rentState: targetRentBal.rentState,
          ...(hamaliCharge > 0 ? { hamaliAmount: hamaliCharge } : {}),
        },
        remarks: input.remarks.trim(),
        performedBy: userId,
        createdAt: new Date(),
      },
    ],
    { session, ordered: true },
  );

  return movementDocs[0].toObject();
}
