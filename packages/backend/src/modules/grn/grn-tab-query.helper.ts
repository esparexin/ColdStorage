import {
  type GrnProfileTab,
  type RentType,
  CHALLAN_ID_REGEX_PATTERNS, resolveEffectiveGrnRentType,
  resolveTotalRentObligation,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { RentExtensionModel } from '../../database/models/rent-extension.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { computeFirstSeasonHamali, type HamaliCommodityConfig } from '../common/hamali-resolution.js';
import { ledgerSignedComposition } from '../inventory/ledger-polarity.js';

/** Computes total GRN rent liability for tab classification using extensions and Hamali share. */
export function computeGrnTabLiability(params: {
  rentType?: string | null;
  inwardDate?: Date | string | null;
  bags: number;
  rentAmount?: number | null;
  outwardRentCharges: number;
  transferCharges?: number;
  sortCharges?: number;
  mergeCharges?: number;
  repackCharges: number;
  extensionAmounts?: number[];
  hamaliRate?: number | null;
  hamaliAmount?: number | null;
  commodity?: HamaliCommodityConfig | null;
}): number {
  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: (params.rentType ?? 'Seasonal') as RentType,
    inwardDate: params.inwardDate,
  });
  const hamaliShare = computeFirstSeasonHamali(
    params.bags,
    params.commodity,
    undefined,
    params.hamaliRate,
    params.hamaliAmount,
  );
  return resolveTotalRentObligation({
    rentType: effectiveRentType,
    rentAmount: params.rentAmount,
    outwardRentCharges: params.outwardRentCharges,
    transferCharges: params.transferCharges ?? 0,
    sortCharges: params.sortCharges ?? 0,
    mergeCharges: params.mergeCharges ?? 0,
    repackCharges: params.repackCharges,
    extensionAmounts: params.extensionAmounts,
    hamaliShare,
  });
}

export interface GrnTabRentSummary {
  remainingBalance: number;
  paymentStatus: 'Settled' | 'Not Settled';
}

export interface GrnFacilityTabResolution {
  targetIds?: string[];
  counts: {
    all: number;
    active: number;
    partial: number;
    pendingPayment: number;
    closed: number;
    merged: number;
  };
  deliveredMap: Map<string, number>;
  rentBalanceMap: Map<string, GrnTabRentSummary>;
}

/**
 * Resolves authoritative facility-wide GRN profile tab classifications, counts,
 * and matching record IDs before pagination.
 */
export async function resolveGrnFacilityTabSummaries(
  facilityId: string,
  selectedTab?: GrnProfileTab,
): Promise<GrnFacilityTabResolution> {
  const isRepackId = { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.repackFamily } };
  const isTransferId = { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.transfer } };
  const isSortId = { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.sorting } };
  const isMergeId = { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.merge } };
  const isNonDeliveryId = { $or: [isRepackId, isTransferId, isSortId, isMergeId] };
  const [deliveryAgg, paymentAgg, extensionAgg, facilityGrns, ledgerAgg, commodities] = await Promise.all([
    DeliveryChallanModel.aggregate<{
      _id: string; totalDelivered: number; totalRentCharge: number; totalTransferCharge: number; totalSortCharge: number; totalMergeCharge: number; totalRepackCharge: number;
    }>([
      { $match: { facilityId, status: 'ISSUED' } },
      {
        $group: {
          _id: '$grnId',
          totalDelivered: { $sum: { $cond: [isNonDeliveryId, 0, { $add: ['$smallBags', '$bigBags'] }] } },
          totalRentCharge: { $sum: { $cond: [isNonDeliveryId, 0, '$rentCharge'] } },
          totalTransferCharge: { $sum: { $cond: [isTransferId, '$rentCharge', 0] } },
          totalSortCharge: { $sum: { $cond: [isSortId, '$rentCharge', 0] } },
          totalMergeCharge: { $sum: { $cond: [isMergeId, '$rentCharge', 0] } },
          totalRepackCharge: { $sum: { $cond: [isRepackId, '$rentCharge', 0] } },
        },
      },
    ]),
    RentPaymentModel.aggregate<{ _id: string; totalPaid: number }>([
      { $match: { facilityId } },
      { $group: { _id: '$grnId', totalPaid: { $sum: '$amountPaid' } } },
    ]),
    RentExtensionModel.aggregate<{ _id: string; amounts: number[] }>([
      { $match: { facilityId } },
      { $group: { _id: '$grnId', amounts: { $push: '$finalAmount' } } },
    ]),
    GrnModel.find({ facilityId })
      .select('id bags date status mergedIntoGrnId mergedIntoGrnNumber rentAmount rentType commodityId hamaliRate hamaliAmount remarks')
      .lean()
      .exec(),
    InventoryTransactionModel.aggregate<{ _id: string; small: number; big: number }>([
      { $match: { facilityId } },
      {
        $group: {
          _id: '$grnId',
          small: { $sum: ledgerSignedComposition.small },
          big: { $sum: ledgerSignedComposition.big },
        },
      },
    ]),
    CommodityModel.find({}).select('id isHamaliApplicable hamaliRate').lean().exec(),
  ]);

  const deliveredMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalDelivered]));
  const rentChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalRentCharge]));
  const transferChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalTransferCharge]));
  const sortChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalSortCharge]));
  const mergeChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalMergeCharge]));
  const repackChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalRepackCharge]));
  const paymentMap = new Map<string, number>(paymentAgg.map((p) => [p._id, p.totalPaid]));
  const extensionMap = new Map<string, number[]>(extensionAgg.map((e) => [e._id, e.amounts]));
  const commodityMap = new Map(commodities.map((c) => [c.id, c]));
  const ledgerMap = new Map<string, number>(
    ledgerAgg.map((l) => [
      String(l._id),
      Number(l.small ?? 0) + Number(l.big ?? 0),
    ]),
  );
  const rentBalanceMap = new Map<string, GrnTabRentSummary>();

  const activeIds: string[] = [];
  const partialIds: string[] = [];
  const pendingPaymentIds: string[] = [];
  const closedIds: string[] = [];
  const mergedIds: string[] = [];
  const zeroBalanceIdsToClose: string[] = [];

  for (const grn of facilityGrns) {
    const isMergedSource = Boolean(grn.mergedIntoGrnId || grn.mergedIntoGrnNumber);
    const isMergedTarget = Boolean(grn.remarks && grn.remarks.includes('[MERGE RECEIVED'));
    const isMerged = isMergedSource || isMergedTarget;

    const delivered = deliveredMap.get(grn.id) ?? 0;
    const rawLedger = ledgerMap.get(grn.id);
    const closing = isMergedSource
      ? 0
      : (rawLedger !== undefined && rawLedger >= 0 ? rawLedger : Math.max(0, grn.bags - delivered));

    const outwardRent = rentChargeMap.get(grn.id) ?? 0;
    const transferCharges = transferChargeMap.get(grn.id) ?? 0;
    const sortCharges = sortChargeMap.get(grn.id) ?? 0;
    const mergeCharges = mergeChargeMap.get(grn.id) ?? 0;
    const repackCharges = repackChargeMap.get(grn.id) ?? 0;
    const totalPaid = paymentMap.get(grn.id) ?? 0;

    const effectiveLiability = computeGrnTabLiability({
      rentType: grn.rentType,
      inwardDate: grn.date,
      bags: grn.bags,
      rentAmount: grn.rentAmount,
      outwardRentCharges: outwardRent,
      transferCharges,
      sortCharges,
      mergeCharges,
      repackCharges,
      extensionAmounts: extensionMap.get(grn.id),
      hamaliRate: grn.hamaliRate,
      hamaliAmount: grn.hamaliAmount,
      commodity: grn.commodityId ? commodityMap.get(grn.commodityId) : null,
    });
    const remainingLiability = Math.max(0, Number((effectiveLiability - totalPaid).toFixed(2)));
    const paymentStatus: 'Settled' | 'Not Settled' = remainingLiability === 0 ? 'Settled' : 'Not Settled';
    rentBalanceMap.set(grn.id, { remainingBalance: remainingLiability, paymentStatus });

    // Self-healing: merged source lots or settled zero-balance lots should be marked CLOSED in DB
    if (((isMergedSource && closing === 0) || (closing === 0 && remainingLiability === 0)) && grn.status !== 'CLOSED') {
      zeroBalanceIdsToClose.push(grn.id);
    }

    // Merged tab: strictly displays merged consignments with remaining active stock (> 0 bags).
    // Zero-balance GRNs (whether merged source lots or outwarded lots) must never appear in the Merged tab.
    if (isMerged && closing > 0 && grn.status !== 'CLOSED') {
      mergedIds.push(grn.id);
    }

    // Closed tab: once balance reaches 0 bags, or status is CLOSED, or merged source lot, it belongs in Closed.
    if (grn.status === 'CLOSED' || closing === 0 || isMergedSource) {
      closedIds.push(grn.id);
      if (remainingLiability > 0 && delivered > 0 && !isMergedSource) {
        pendingPaymentIds.push(grn.id);
      }
      continue;
    }

    // Status is 'OPEN' and stock is remaining (> 0 bags)
    if (delivered === 0 && closing > 0) {
      activeIds.push(grn.id);
    } else {
      if (closing > 0) {
        partialIds.push(grn.id);
      }
      if (remainingLiability > 0) {
        pendingPaymentIds.push(grn.id);
      }
    }
  }

  if (zeroBalanceIdsToClose.length > 0) {
    void GrnModel.updateMany(
      { id: { $in: zeroBalanceIdsToClose }, status: { $ne: 'CLOSED' } },
      { $set: { status: 'CLOSED', updatedAt: new Date() } },
    ).catch(() => {});
  }

  const counts = {
    all: facilityGrns.length,
    active: activeIds.length,
    partial: partialIds.length,
    pendingPayment: pendingPaymentIds.length,
    closed: closedIds.length,
    merged: mergedIds.length,
  };

  const tabMap: Partial<Record<GrnProfileTab, string[]>> = {
    ACTIVE: activeIds, PARTIAL: partialIds, PENDING_PAYMENT: pendingPaymentIds, CLOSED: closedIds, MERGED: mergedIds,
  };
  return {
    targetIds: selectedTab ? tabMap[selectedTab] : undefined,
    counts,
    deliveredMap,
    rentBalanceMap,
  };
}
