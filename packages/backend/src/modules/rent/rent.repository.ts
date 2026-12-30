import type { ClientSession } from 'mongoose';
import { CHALLAN_KIND_REGEX_EXPRS, NON_DELIVERY_CHALLAN_ID_EXPR } from '../grn/grn-list-query.helper.js';
import { classifyChallanBillKind, type RentPayment } from '@cold-storage/contracts';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';
import { RentPaymentModel, type RentPaymentDoc } from '../../database/models/rent-payment.model.js';

export function toPaymentEntity(doc: RentPaymentDoc): RentPayment {
  return {
    id: doc.id, facilityId: doc.facilityId, grnId: doc.grnId, grnNumber: doc.grnNumber,
    customerId: doc.customerId ?? null, customerName: doc.customerName ?? null,
    deliveryId: doc.deliveryId ?? null, challanNumber: doc.challanNumber ?? null, gpNumber: doc.gpNumber ?? null,
    receiptNumber: doc.receiptNumber, amountPaid: doc.amountPaid, paymentMode: doc.paymentMode,
    paymentDate: doc.paymentDate, notes: doc.notes ?? null, createdBy: doc.createdBy, createdAt: doc.createdAt,
  };
}

export interface OutwardRentInfo {
  outwardHamali: number; settlementHamali: number;
  total: number;
  repackTotal: number;
  transferTotal: number;
  sortTotal: number;
  mergeTotal: number;
  earliestCreatedAt: Date | null;
}

const { isRepackId, isTransferId, isSortId, isMergeId } = CHALLAN_KIND_REGEX_EXPRS;

export const settlementHamaliSum = { $sum: { $cond: [{ $eq: ['$billScope', 'MOVEMENT_SETTLEMENT'] }, '$billedHamaliAmount', 0] } };
export const releasedHamaliSum = { $sum: { $cond: [{ $and: [{ $eq: ['$billScope', 'OUTWARD'] }, { $gt: ['$gpNumber', ''] }] }, '$billedHamaliAmount', 0] } };
function buildOutwardRentGroupStage(idExpr: string | null) {
  return {
    $group: {
      _id: idExpr,
      total: { $sum: { $cond: [NON_DELIVERY_CHALLAN_ID_EXPR, 0, '$rentCharge'] } },
      outwardHamali: releasedHamaliSum,
      settlementHamali: settlementHamaliSum,
      repackTotal: { $sum: { $cond: [isRepackId, '$rentCharge', 0] } },
      transferTotal: { $sum: { $cond: [isTransferId, '$rentCharge', 0] } },
      sortTotal: { $sum: { $cond: [isSortId, '$rentCharge', 0] } },
      mergeTotal: { $sum: { $cond: [isMergeId, '$rentCharge', 0] } },
      earliestCreatedAt: {
        $min: { $cond: [{ $gt: ['$rentCharge', 0] }, '$createdAt', null] },
      },
    },
  };
}

function toOutwardRentInfo(doc?: {
  total?: number;
  outwardHamali?: number; settlementHamali?: number;
  repackTotal?: number;
  transferTotal?: number;
  sortTotal?: number;
  mergeTotal?: number;
  earliestCreatedAt?: Date | string | null;
}): OutwardRentInfo {
  return {
    settlementHamali: doc?.settlementHamali ?? 0, outwardHamali: doc?.outwardHamali ?? 0,
    total: doc?.total ?? 0,
    repackTotal: doc?.repackTotal ?? 0,
    transferTotal: doc?.transferTotal ?? 0,
    sortTotal: doc?.sortTotal ?? 0,
    mergeTotal: doc?.mergeTotal ?? 0,
    earliestCreatedAt: doc?.earliestCreatedAt ? new Date(doc.earliestCreatedAt) : null,
  };
}

export function summarizeOutwardRentFromChallans(challans: readonly DeliveryChallanDoc[]): OutwardRentInfo {
  const info = toOutwardRentInfo();
  for (const c of challans) {
    const charge = c.rentCharge ?? 0;
    if (c.billScope === 'MOVEMENT_SETTLEMENT') info.settlementHamali += c.billedHamaliAmount ?? 0;
    const kind = classifyChallanBillKind(c.id);
    if (c.billScope === 'PRIOR_STOCK' || kind === 'REPACK_LABOR' || kind === 'REPACK_OLD_BAGS') info.repackTotal += charge;
    else if (kind === 'TRANSFER') info.transferTotal += charge;
    else if (kind === 'SORTING') info.sortTotal += charge;
    else if (kind === 'MERGE') info.mergeTotal += charge;
    else {
      info.total += charge;
      if (c.billScope === 'OUTWARD' && c.gpNumber) info.outwardHamali += c.billedHamaliAmount ?? 0;
    }
    if (charge > 0 && c.createdAt) {
      const created = new Date(c.createdAt);
      if (!info.earliestCreatedAt || created < info.earliestCreatedAt) info.earliestCreatedAt = created;
    }
  }
  return info;
}

function groupByGrnId<T extends { grnId: string }>(docs: readonly T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const doc of docs) {
    const existing = grouped.get(doc.grnId);
    if (existing) existing.push(doc);
    else grouped.set(doc.grnId, [doc]);
  }
  return grouped;
}

export const PAYMENT_SUMMARY_FIELDS =
  'id facilityId grnId grnNumber customerId customerName deliveryId challanNumber gpNumber receiptNumber amountPaid paymentMode paymentDate notes createdBy createdAt';
export const CHALLAN_SUMMARY_FIELDS =
  'id grnId challanNumber gpNumber date smallBags bigBags rentCharge movementId billScope hamaliGenerationMode billedHamaliRate billedHamaliBags billedHamaliAmount createdAt';

export class RentRepository {
  public async findPaymentsByGrnId(
    facilityId: string,
    grnId: string,
    session?: ClientSession,
  ): Promise<RentPaymentDoc[]> {
    return RentPaymentModel.find({ facilityId, grnId }, null, { session })
      .sort({ paymentDate: -1, _id: -1 })
      .lean<RentPaymentDoc[]>()
      .exec();
  }

  /** Payments for a specific set of GRNs. Scoped counterpart of the facility-wide query. */
  public async findPaymentsByGrnIdsGrouped(
    facilityId: string,
    grnIds: string[],
  ): Promise<Map<string, RentPaymentDoc[]>> {
    const docs = await RentPaymentModel.find({ facilityId, grnId: { $in: grnIds } }, null, { lean: true })
      .select(PAYMENT_SUMMARY_FIELDS)
      .sort({ paymentDate: -1, _id: -1 })
      .lean<RentPaymentDoc[]>()
      .exec();
    return groupByGrnId(docs);
  }

  /** Issued delivery challans grouped by GRN in a single sorted scan (optionally scoped to grnIds). */
  public async findIssuedChallansByGrnIdsGrouped(
    facilityId: string,
    grnIds?: string[],
    session?: ClientSession,
    selectFields?: string,
  ): Promise<Map<string, DeliveryChallanDoc[]>> {
    if (grnIds && grnIds.length === 0) return new Map();
    const filter = grnIds
      ? { facilityId, status: 'ISSUED', grnId: { $in: grnIds } }
      : { facilityId, status: 'ISSUED' };
    const query = DeliveryChallanModel.find(filter, null, { session, lean: true }).sort({ date: 1, createdAt: 1 });
    if (selectFields) query.select(selectFields);
    const docs = await query.lean<DeliveryChallanDoc[]>().exec();
    return groupByGrnId(docs);
  }

  /** Outward rent charges and earliest creation date for a specific set of GRNs. */
  public async getOutwardRentInfoByGrnIdsGrouped(
    facilityId: string,
    grnIds: string[],
  ): Promise<Map<string, OutwardRentInfo>> {
    const agg = await DeliveryChallanModel.aggregate([
      { $match: { facilityId, status: 'ISSUED', grnId: { $in: grnIds } } },
      buildOutwardRentGroupStage('$grnId'),
    ]);
    const grouped = new Map<string, OutwardRentInfo>();
    for (const doc of agg) {
      grouped.set(doc._id, toOutwardRentInfo(doc));
    }
    return grouped;
  }

  public async findPaymentsByFacilityGrouped(
    facilityId: string,
  ): Promise<Map<string, RentPaymentDoc[]>> {
    const docs = await RentPaymentModel.find({ facilityId }, null, { lean: true })
      .select(PAYMENT_SUMMARY_FIELDS)
      .sort({ paymentDate: -1, _id: -1 })
      .lean<RentPaymentDoc[]>()
      .exec();
    return groupByGrnId(docs);
  }

  public async getTotalPaidForGrn(
    facilityId: string,
    grnId: string,
    session?: ClientSession,
  ): Promise<number> {
    const agg = await RentPaymentModel.aggregate([
      { $match: { facilityId, grnId } },
      { $group: { _id: null, total: { $sum: '$amountPaid' } } },
    ]).session(session ?? null);

    return agg[0]?.total ?? 0;
  }

  public async getOutwardRentInfoForGrn(
    facilityId: string,
    grnId: string,
    session?: ClientSession,
  ): Promise<OutwardRentInfo> {
    const agg = await DeliveryChallanModel.aggregate([
      { $match: { facilityId, grnId, status: 'ISSUED' } },
      buildOutwardRentGroupStage(null),
    ]).session(session ?? null);

    return toOutwardRentInfo(agg[0]);
  }

  public async getOutwardRentInfoByFacilityGrouped(
    facilityId: string,
  ): Promise<Map<string, OutwardRentInfo>> {
    const agg = await DeliveryChallanModel.aggregate([
      { $match: { facilityId, status: 'ISSUED' } },
      buildOutwardRentGroupStage('$grnId'),
    ]);

    const grouped = new Map<string, OutwardRentInfo>();
    for (const doc of agg) {
      grouped.set(doc._id, toOutwardRentInfo(doc));
    }
    return grouped;
  }

  public async findByReceiptNumber(
    facilityId: string,
    receiptNumber: string,
  ): Promise<RentPaymentDoc | null> {
    return RentPaymentModel.findOne({ facilityId, receiptNumber }).lean<RentPaymentDoc>().exec();
  }

  public async createPayment(
    data: {
      id: string;
      facilityId: string;
      grnId: string;
      grnNumber: string;
      customerId?: string | null;
      customerName?: string | null;
      deliveryId?: string | null;
      challanNumber?: string | null;
      gpNumber?: string | null;
      receiptNumber: string;
      requestHash?: string;
      amountPaid: number;
      paymentMode: 'Cash' | 'UPI';
      paymentDate: Date;
      notes?: string | null;
      createdBy: string;
    },
    session?: ClientSession,
  ): Promise<RentPaymentDoc> {
    const docs = await RentPaymentModel.create([data], { session });
    return docs[0].toObject() as RentPaymentDoc;
  }
}

export const rentRepository = new RentRepository();
