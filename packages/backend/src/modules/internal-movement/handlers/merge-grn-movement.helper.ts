import { resolveActiveStorageRent } from '../movement-historical-rent.helper.js';
import mongoose from 'mongoose';
import {
  isHybridBagCategory,
  type BagType, type MergeGrnInput, type RentType,
} from '@cold-storage/contracts';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import type { RentBalance } from '../../common/rent-balance.js';

export { createMergePutawayTransaction, type CreateMergePutawayTransactionParams } from '../merge-persistence.helper.js';

export interface ResolveMergeTargetRentAmountParams {
  session?: mongoose.ClientSession; isRepackSelected?: boolean;
  actualMovedBags: number;
  resultingBagType: BagType;
  newSmall: number;
  newBig: number;
  moveDate: Date;
  targetGrn: {
    commodityId: string; date: Date;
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

export async function resolveMergeTargetRentAmount(params: ResolveMergeTargetRentAmountParams): Promise<number | null> {
  const {
    actualMovedBags, resultingBagType, newSmall, newBig, targetGrn,
    effectiveTargetRentType, fallbackRates, finalCarriedRent, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
    hamaliRate, hamaliGenerationMode, priorActiveDeliveredRent,
  } = params;
  const repackedRent = await resolveActiveStorageRent(targetGrn, params.moveDate, {
    rentType: effectiveTargetRentType ?? targetGrn.rentType,
    resultingBagType,
    newTotalBags: actualMovedBags, storageOnly: true,
    newSmallBags: newSmall,
    newBigBags: newBig,
    previousRentAmount: targetGrn.rentAmount,
    bagPrice: targetGrn.bagPrice,
    smallBagPrice: targetGrn.smallBagPrice ?? fallbackRates?.smallRate,
    bigBagPrice: targetGrn.bigBagPrice ?? fallbackRates?.bigRate,
    fallbackRates,
    repackBagPrice,
    repackSeasonalBagPrice,
    repackMonthlyBagPrice,
    hamaliRate,
    hamaliGenerationMode,
    priorActiveDeliveredRent,
  }, params.session);
  return repackedRent == null ? null : Number((repackedRent + finalCarriedRent).toFixed(2));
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
        sourceBagType: input.sourceBagType ?? (input.sourceBagCategory && isHybridBagCategory(input.sourceBagCategory) ? 'Hybrid' : undefined),
        sourceBagCategory: input.sourceBagCategory ?? undefined,
        sourceQuantity: input.sourceQuantity ?? undefined,
        sourceBagPrice: input.sourceBagPrice ?? undefined,
        sourceSeasonalBagPrice: input.sourceSeasonalBagPrice ?? undefined,
        sourceMonthlyBagPrice: input.sourceMonthlyBagPrice ?? undefined,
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
        referenceWeight: input.referenceWeight ?? undefined,
        idempotencyKey: idempotencyKey ?? undefined,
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
