import mongoose from 'mongoose';
import {
  calculateRentAmount, isHybridBagCategory,
  type BagType, type MergeGrnInput, type RentType,
} from '@cold-storage/contracts';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import type { RentBalance } from '../../common/rent-balance.js';

export { createMergePutawayTransaction, type CreateMergePutawayTransactionParams } from '../merge-persistence.helper.js';

export function resolveMergeTargetRentAmount(params: {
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
}): number {
  const {
    isRepackSelected, actualMovedBags, resultingBagType, newSmall, newBig, targetGrn,
    effectiveTargetRentType, fallbackRates, finalCarriedRent, repackBagPrice, repackSeasonalBagPrice, repackMonthlyBagPrice,
  } = params;
  if (!isRepackSelected) {
    return Number((targetGrn.rentAmount + finalCarriedRent).toFixed(2));
  }
  const activeRentType = effectiveTargetRentType ?? targetGrn.rentType;
  const isHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const hybridRate = activeRentType === 'Monthly'
    ? (repackMonthlyBagPrice ?? repackBagPrice ?? repackSeasonalBagPrice ?? targetGrn.bagPrice)
    : (repackSeasonalBagPrice ?? repackBagPrice ?? repackMonthlyBagPrice ?? targetGrn.bagPrice);
  const resolvedSmallPrice = targetGrn.smallBagPrice ?? fallbackRates?.smallRate;
  const resolvedBigPrice = targetGrn.bigBagPrice ?? fallbackRates?.bigRate;
  const repackedRent = calculateRentAmount({
    rentType: activeRentType,
    bags: actualMovedBags,
    bagType: resultingBagType,
    smallBags: newSmall,
    bigBags: newBig,
    bagPrice: isHybrid ? (hybridRate ?? undefined) : (targetGrn.bagPrice ?? undefined),
    smallBagPrice: isHybrid ? undefined : resolvedSmallPrice,
    bigBagPrice: isHybrid ? undefined : resolvedBigPrice,
    rentAmount: targetGrn.rentAmount,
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
        ...(hamaliCharge > 0
          ? {
              hamaliBags,
              hamaliRate,
              hamaliCharge,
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
