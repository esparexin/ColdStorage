import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import {
  isHybridBagCategory,
  resolveMergedBagType,
  type BagType,
  type MergeGrnInput,
  type RentPayment,
} from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { counterService } from '../../common/counter.service.js';
import type { LedgerBalance } from '../../inventory/ledger-balance.js';
import type { MergeSourceGrn, SourceRentResolution } from './merge-grn.helper.js';
import { createMergeRepackHamaliPayment, type RepackHamaliResolution } from './merge-repack-hamali.helper.js';

export interface CreateMergeSourceSettlementBillParams {
  facilityId: string;
  sourceGrn: MergeSourceGrn;
  targetGrnNumber: string;
  movementDate: Date;
  ledgerBalance: LedgerBalance;
  rentResolution: SourceRentResolution;
  resolvedBagType: string;
  userId: string;
  session: mongoose.ClientSession;
  confirmedSmallBags?: number;
  confirmedBigBags?: number;
}

async function createInternalMovementChallanBill(params: {
  idPrefix: string;
  facilityId: string;
  grn: {
    id: string;
    grnNumber: string;
    customerId?: string | null;
    customerName?: string | null;
    commodityId: string;
    commodityName?: string | null;
    chamber?: string | null;
    marks?: string | null;
  };
  date: Date;
  bagType: string;
  smallBags: number;
  bigBags: number;
  rentCharge: number;
  remarks: string;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ deliveryId: string; challanNumber: string } | null> {
  const { idPrefix, facilityId, grn, date, bagType, smallBags, bigBags, rentCharge, remarks, userId, session } = params;
  if (smallBags + bigBags <= 0) return null;

  const challanNumber = await counterService.generateDeliveryChallanNumber(facilityId, date, session);
  const deliveryId = `${idPrefix}-${randomUUID()}`;

  await DeliveryChallanModel.create(
    [
      {
        id: deliveryId,
        facilityId,
        challanNumber,
        date,
        grnId: grn.id,
        grnNumber: grn.grnNumber,
        customerId: grn.customerId || '',
        customerName: grn.customerName || 'N/A',
        commodityId: grn.commodityId,
        commodityName: grn.commodityName || 'Commodity',
        chamber: grn.chamber || 'N/A',
        bagType,
        smallBags,
        bigBags,
        marks: grn.marks || null,
        gpNumber: null,
        rentCharge,
        status: 'ISSUED',
        issuedBy: userId,
        remarks,
      },
    ],
    { session, ordered: true },
  );

  return { deliveryId, challanNumber };
}

/**
 * Creates an authoritative settlement delivery challan / rent bill for a merged-out source GRN.
 * This ensures that historical expired storage rent dues appear on the Rent ledger as an actionable
 * 'Pending Due' with an interactive 'Collect Rent / Pay Now' card, leading directly to official
 * Cash Memo (#RRCPT) issuance.
 */
export async function createMergeSourceSettlementBill(
  params: CreateMergeSourceSettlementBillParams,
): Promise<string | null> {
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

  const created = await createInternalMovementChallanBill({
    idPrefix: 'del-mrg',
    facilityId,
    grn: { ...sourceGrn, marks: sourceGrn.remarks || null },
    date: movementDate,
    bagType: resolvedBagType,
    smallBags,
    bigBags,
    rentCharge: rentResolution.effectiveRentAmount,
    remarks: `Consignment Merge Settlement into GRN ${targetGrnNumber}`,
    userId,
    session,
  });

  return created?.challanNumber ?? null;
}

/**
 * Issues an unpaid Repacking bill/receivable against the Target GRN.
 * Payment remains uncollected/Not Settled unless explicitly recorded and confirmed.
 */
export async function createTargetRepackingBill(params: {
  facilityId: string;
  targetGrn: MergeSourceGrn & { commodityName?: string | null; chamber?: string | null; marks?: string | null };
  moveDate: Date;
  repackHamali: RepackHamaliResolution;
  resultingBagType: string;
  smallBags: number;
  bigBags: number;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ deliveryId: string; challanNumber: string } | null> {
  const { facilityId, targetGrn, moveDate, repackHamali, resultingBagType, smallBags, bigBags, userId, session } = params;
  if (!repackHamali.isRepackingSelected || repackHamali.repackHamaliCharge <= 0) return null;

  const isHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const effSmall = isHybrid ? repackHamali.repackHamaliBags : smallBags;
  const effBig = isHybrid ? 0 : bigBags;

  return createInternalMovementChallanBill({
    idPrefix: 'del-rpk',
    facilityId,
    grn: targetGrn,
    date: moveDate,
    bagType: resultingBagType,
    smallBags: effSmall,
    bigBags: effBig,
    rentCharge: repackHamali.repackHamaliCharge,
    remarks: `Repacking (${repackHamali.repackHamaliBags} bags @ ₹${repackHamali.repackHamaliRate}/bag)`,
    userId,
    session,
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
  repackHamali: RepackHamaliResolution;
  remainingPaymentPool: number;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ paymentDoc?: RentPayment; remainingPaymentPool: number; isRepackedHybrid: boolean }> {
  const {
    facilityId, targetGrn, sourceGrns, input, destinationChamber, totalMovedSmall, totalMovedBig,
    moveDate, repackHamali, remainingPaymentPool, userId, session,
  } = params;
  const isRepackedHybrid = Boolean(
    input.isRepackSelected &&
      (isHybridBagCategory(input.sourceBagCategory) ||
        isHybridBagCategory(input.sourceBagType) ||
        isHybridBagCategory(input.targetBagCategory) ||
        isHybridBagCategory(input.targetBagType)),
  );
  const repackBillBagType = isRepackedHybrid
    ? 'Hybrid'
    : resolveMergedBagType({
        targetBagType: targetGrn.bagType,
        sourceBagTypes: sourceGrns.map((s) => s.bagType),
        newSmallBags: totalMovedSmall,
        newBigBags: totalMovedBig,
      });
  const countMatchesSplit = totalMovedSmall + totalMovedBig === repackHamali.repackHamaliBags;
  const repackBill = await createTargetRepackingBill({
    facilityId,
    targetGrn: { ...targetGrn, chamber: destinationChamber },
    moveDate,
    repackHamali,
    resultingBagType: repackBillBagType,
    smallBags: countMatchesSplit ? totalMovedSmall : repackHamali.repackHamaliBags,
    bigBags: countMatchesSplit ? totalMovedBig : 0,
    userId,
    session,
  });
  if (remainingPaymentPool > 0.01 && repackBill && repackHamali.repackHamaliCharge > 0) {
    const payAmount = Math.min(remainingPaymentPool, repackHamali.repackHamaliCharge);
    const paymentDoc = await createMergeRepackHamaliPayment({
      facilityId, targetGrn, moveDate, repackHamali: { ...repackHamali, repackHamaliCharge: payAmount },
      deliveryId: repackBill.deliveryId, challanNumber: repackBill.challanNumber,
      paymentMode: input.sourcePaymentMode, userId, session,
    });
    return {
      paymentDoc,
      remainingPaymentPool: paymentDoc ? Math.max(0, Number((remainingPaymentPool - payAmount).toFixed(2))) : remainingPaymentPool,
      isRepackedHybrid,
    };
  }
  return { remainingPaymentPool, isRepackedHybrid };
}
