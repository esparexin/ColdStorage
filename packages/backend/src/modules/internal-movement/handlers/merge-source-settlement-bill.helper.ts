import mongoose from 'mongoose';
import {
  isHybridBagCategory,
  resolveMergedBagType,
  type BagType,
  type InternalMovementRecord,
  type MergeGrnInput,
  type RentPayment,
} from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { RentPaymentModel } from '../../../database/models/rent-payment.model.js';
import type { LedgerBalance } from '../../inventory/ledger-balance.js';
import { toPaymentEntity } from '../../rent/rent.repository.js';
import type { MergeSourceGrn, SourceRentResolution } from './merge-grn.helper.js';
import { createMergeRepackHamaliPayment, type RepackHamaliResolution } from './merge-repack-hamali.helper.js';
import { insertInternalMovementChallanBill } from '../movement-challan.helper.js';

export interface CreateMergeSourceSettlementBillParams {
  facilityId: string;
  sourceGrn: MergeSourceGrn;
  targetGrnNumber: string;
  movementId?: string;
  movementDate: Date;
  ledgerBalance: LedgerBalance;
  rentResolution: SourceRentResolution;
  resolvedBagType: string;
  userId: string;
  session: mongoose.ClientSession;
  confirmedSmallBags?: number;
  confirmedBigBags?: number;
}

/** Creates a settlement delivery challan / rent bill for a merged-out source GRN. */
export async function createMergeSourceSettlementBill(
  params: CreateMergeSourceSettlementBillParams,
): Promise<{ deliveryId: string; challanNumber: string } | null> {
  const {
    facilityId,
    sourceGrn,
    targetGrnNumber,
    movementDate,
    ledgerBalance,
    rentResolution,
    resolvedBagType,
    userId,
    session,
  } = params;

  if (ledgerBalance.total <= 0) return null;

  const isHybrid = resolvedBagType === 'Hybrid' || isHybridBagCategory(resolvedBagType);
  const smallBags = isHybrid ? ledgerBalance.total : (params.confirmedSmallBags ?? ledgerBalance.smallBags);
  const bigBags = isHybrid ? 0 : (params.confirmedBigBags ?? ledgerBalance.bigBags);
  const billAmount =
    rentResolution.incrementalBillAmount !== undefined
      ? rentResolution.incrementalBillAmount
      : Math.max(rentResolution.sourceTotalDue, rentResolution.effectiveRentAmount);

  if (smallBags + bigBags <= 0 || billAmount <= 0) return null;
  const created = await insertInternalMovementChallanBill({
    idPrefix: 'del-mrg', movementId: params.movementId,
    facilityId,
    grnId: sourceGrn.id,
    grnNumber: sourceGrn.grnNumber,
    customerId: sourceGrn.customerId || '',
    customerName: sourceGrn.customerName || 'N/A',
    commodityId: sourceGrn.commodityId,
    commodityName: sourceGrn.commodityName || 'Commodity',
    chamber: sourceGrn.chamber || 'N/A',
    bagType: resolvedBagType,
    smallBags,
    bigBags,
    marks: sourceGrn.remarks || null,
    rentCharge: billAmount, billScope: 'PRIOR_STOCK', billedNetRentAmount: billAmount, billedHamaliAmount: 0,
    remarks: `Consignment Merge Settlement into GRN ${targetGrnNumber}`,
    date: movementDate,
    userId,
    session,
  });

  return created;
}

/**
 * Issues an unpaid Repacking bill/receivable against the Target GRN.
 * Payment remains uncollected/Not Settled unless explicitly recorded and confirmed.
 */
export async function createTargetRepackingBill(params: {
  facilityId: string;
  targetGrn: MergeSourceGrn & { commodityName?: string | null; chamber?: string | null; marks?: string | null };
  moveDate: Date;
  movementId?: string | null;
  repackHamali: RepackHamaliResolution;
  resultingBagType: string;
  smallBags: number;
  bigBags: number;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ deliveryId: string; challanNumber: string } | null> {
  const { facilityId, targetGrn, moveDate, movementId, repackHamali, resultingBagType, smallBags, bigBags, userId, session } = params;
  if (!repackHamali.isRepackingSelected || repackHamali.repackHamaliCharge <= 0 || repackHamali.hamaliGenerationMode === 'DEFER') return null;

  const isHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const effSmall = isHybrid ? repackHamali.repackHamaliBags : smallBags;
  const effBig = isHybrid ? 0 : bigBags;
  if (effSmall + effBig <= 0) return null;

  return insertInternalMovementChallanBill({
    idPrefix: 'del-rpk',
    facilityId,
    grnId: targetGrn.id,
    grnNumber: targetGrn.grnNumber,
    customerId: targetGrn.customerId || '',
    customerName: targetGrn.customerName || 'N/A',
    commodityId: targetGrn.commodityId,
    commodityName: targetGrn.commodityName || 'Commodity',
    chamber: targetGrn.chamber || 'N/A',
    bagType: resultingBagType,
    smallBags: effSmall,
    bigBags: effBig,
    marks: targetGrn.marks || null,
    rentCharge: repackHamali.repackHamaliCharge,
    remarks: `Repacking (${repackHamali.repackHamaliBags} bags @ ₹${repackHamali.repackHamaliRate}/bag)`,
    date: moveDate,
    userId,
    session,
    movementId: movementId ?? null,
    billScope: 'REPACK_NEW_BAGS',
    hamaliGenerationMode: 'GENERATE',
    billedHamaliRate: repackHamali.repackHamaliRate,
    billedHamaliBags: repackHamali.repackHamaliBags,
    billedNetRentAmount: 0,
    billedHamaliAmount: repackHamali.repackHamaliCharge,
  });
}

/** Issues unpaid Target Repacking receivable and optionally settles it if explicit payment was provided. */
export async function issueTargetRepackingBillWithOptionalPayment(params: {
  facilityId: string;
  targetGrn: MergeSourceGrn & { commodityName?: string | null; chamber?: string | null; marks?: string | null };
  sourceGrns: Array<{ bagType: BagType }>;
  input: MergeGrnInput;
  destinationChamber: string;
  totalMovedSmall: number;
  totalMovedBig: number;
  moveDate: Date;
  movementId?: string | null;
  repackHamali: RepackHamaliResolution;
  remainingPaymentPool: number;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ paymentDoc?: RentPayment; remainingPaymentPool: number; isRepackedHybrid: boolean }> {
  const {
    facilityId, targetGrn, sourceGrns, input, destinationChamber, totalMovedSmall, totalMovedBig,
    moveDate, movementId, repackHamali, remainingPaymentPool, userId, session,
  } = params;
  const isRepackedHybrid = Boolean(
    input.isRepackSelected &&
      (isHybridBagCategory(input.sourceBagCategory) || isHybridBagCategory(input.sourceBagType) ||
        isHybridBagCategory(input.targetBagCategory) || isHybridBagCategory(input.targetBagType)),
  );
  const repackBillBagType = isRepackedHybrid
    ? 'Hybrid'
    : resolveMergedBagType({ targetBagType: targetGrn.bagType, sourceBagTypes: sourceGrns.map((s) => s.bagType), newSmallBags: totalMovedSmall, newBigBags: totalMovedBig });
  const countMatchesSplit = totalMovedSmall + totalMovedBig === repackHamali.repackHamaliBags;
  const repackBill = await createTargetRepackingBill({
    facilityId, targetGrn: { ...targetGrn, chamber: destinationChamber }, moveDate, movementId, repackHamali, resultingBagType: repackBillBagType,
    smallBags: countMatchesSplit ? totalMovedSmall : repackHamali.repackHamaliBags, bigBags: countMatchesSplit ? totalMovedBig : 0, userId, session,
  });
  if (remainingPaymentPool > 0.01 && repackBill && repackHamali.repackHamaliCharge > 0) {
    const payAmount = Math.min(remainingPaymentPool, repackHamali.repackHamaliCharge);
    const paymentDoc = await createMergeRepackHamaliPayment({
      facilityId, targetGrn, moveDate, repackHamali: { ...repackHamali, repackHamaliCharge: payAmount },
      deliveryId: repackBill.deliveryId, challanNumber: repackBill.challanNumber, paymentMode: input.sourcePaymentMode, userId, session,
    });
    return { paymentDoc, remainingPaymentPool: paymentDoc ? Math.max(0, Number((remainingPaymentPool - payAmount).toFixed(2))) : remainingPaymentPool, isRepackedHybrid };
  }
  return { remainingPaymentPool, isRepackedHybrid };
}

/** Loads Cash Memos recorded during an earlier merge transaction for idempotent replay parity. */
export async function findMergeReplayPayments(
  facilityId: string, movement: InternalMovementRecord, session: mongoose.ClientSession,
): Promise<RentPayment[]> {
  const grnIds = [movement.targetGrnId, ...(movement.sourceGrnIds ?? [])].filter((id): id is string => Boolean(id));
  if (grnIds.length === 0) return [];
  const challans = await DeliveryChallanModel.find(
    { facilityId, grnId: { $in: grnIds }, date: movement.movementDate, id: { $regex: /^del-(?:rpk|mrg)-/ } }, null, { session },
  ).lean().exec();
  const challanIds = challans.map((c) => c.id);
  if (challanIds.length === 0) return [];
  const docs = await RentPaymentModel.find({ facilityId, deliveryId: { $in: challanIds } }, null, { session }).lean().exec();
  return docs.map((d) => toPaymentEntity(d as never));
}
