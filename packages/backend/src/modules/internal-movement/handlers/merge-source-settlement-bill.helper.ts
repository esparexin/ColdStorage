import mongoose from 'mongoose';
import {
  isHybridBagCategory,
  type InternalMovementRecord,
  type RentPayment,
} from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { RentPaymentModel } from '../../../database/models/rent-payment.model.js';
import type { LedgerBalance } from '../../inventory/ledger-balance.js';
import { toPaymentEntity } from '../../rent/rent.repository.js';
import type { MergeSourceGrn, SourceRentResolution } from './merge-grn.helper.js';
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
    ...(rentResolution.yearlyHybridRates ? { yearlyHybridRates: rentResolution.yearlyHybridRates } : {}),
    ...(rentResolution.periodRatesByKey ? { periodRatesByKey: rentResolution.periodRatesByKey } : {}),
    remarks: `Consignment Merge Settlement into GRN ${targetGrnNumber}`,
    date: movementDate,
    userId,
    session,
  });

  return created;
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
