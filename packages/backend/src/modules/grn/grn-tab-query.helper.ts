import {
  type GrnProfileTab,
  type RentType,
  resolveEffectiveGrnRentType,
  resolveTotalRentObligation,
} from '@cold-storage/contracts';
import { GrnModel } from '../../database/models/grn.model.js';
import { logger } from '../../utils/logger.js';
import { type HamaliCommodityConfig } from '../common/hamali-resolution.js';
import { toBalance, type LedgerBalance } from '../inventory/ledger-balance.js';
import { fetchGrnTabAggregations } from './grn-stock-query.helper.js';

/** Computes total GRN rent liability for tab classification using extensions and Hamali share. */
export function computeGrnTabLiability(params: {
  rentType?: string | null;
  inwardDate?: Date | string | null;
  bags: number;
  rentAmount?: number | null;
  outwardRentCharges: number;
  outwardHamali?: number; settlementHamali?: number;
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
  return resolveTotalRentObligation({
    rentType: effectiveRentType,
    rentAmount: params.rentAmount,
    outwardRentCharges: params.outwardRentCharges,
    transferCharges: params.transferCharges ?? 0,
    sortCharges: params.sortCharges ?? 0,
    mergeCharges: params.mergeCharges ?? 0,
    repackCharges: params.repackCharges,
    extensionAmounts: params.extensionAmounts,
    outwardHamali: params.outwardHamali, settlementHamali: params.settlementHamali,
  });
}

export interface GrnTabRentSummary {
  remainingBalance: number;
  paymentStatus: 'Settled' | 'Not Settled';
}

export interface GrnFacilityTabResolution {
  targetIds?: string[];
  orderedAllIds: string[];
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
  ledgerMap: Map<string, number>;
  balanceMap: Map<string, LedgerBalance>;
}

/**
 * Resolves authoritative facility-wide GRN profile tab classifications, counts,
 * and matching record IDs before pagination.
 */
export async function resolveGrnFacilityTabSummaries(
  facilityId: string,
  selectedTab?: GrnProfileTab,
  options?: { includeCounts?: boolean },
): Promise<GrnFacilityTabResolution> {
  const includeCounts = options?.includeCounts !== false;
  const needFinanceAggs = includeCounts || selectedTab === 'PENDING_PAYMENT';
  const needDeliveryAgg = includeCounts || selectedTab !== 'CLOSED';
  const grnFilter: Record<string, unknown> = { facilityId };
  if (!includeCounts && selectedTab === 'MERGED') {
    grnFilter.status = { $ne: 'CLOSED' };
    grnFilter.$or = [
      { mergedIntoGrnId: { $ne: null } },
      { mergedIntoGrnNumber: { $ne: null } },
      { remarks: /\[MERGE RECEIVED/ },
    ];
  } else if (!includeCounts && (selectedTab === 'ACTIVE' || selectedTab === 'PARTIAL')) {
    grnFilter.status = 'OPEN';
    grnFilter.mergedIntoGrnId = null;
    grnFilter.mergedIntoGrnNumber = null;
  }

  const facilityGrns = await GrnModel.find(grnFilter)
    .sort({ date: -1, createdAt: -1, id: -1 })
    .select('id bags date status mergedIntoGrnId mergedIntoGrnNumber rentAmount rentType commodityId hamaliRate hamaliAmount remarks')
    .batchSize(5000)
    .lean()
    .exec();

  const scopedIds = !includeCounts && selectedTab === 'MERGED' ? facilityGrns.map((g) => g.id) : null;
  const [deliveryAgg, paymentAgg, extensionAgg, ledgerAgg] = await fetchGrnTabAggregations({
    facilityId,
    needDeliveryAgg,
    needFinanceAggs,
    scopedIds,
  });

  const deliveredMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalDelivered]));
  const billed = new Map(deliveryAgg.map((d) => [d._id, d]));
  const rentChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalRentCharge]));
  const transferChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalTransferCharge]));
  const sortChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalSortCharge]));
  const mergeChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalMergeCharge]));
  const repackChargeMap = new Map<string, number>(deliveryAgg.map((d) => [d._id, d.totalRepackCharge]));
  const paymentMap = new Map<string, number>(paymentAgg.map((p) => [p._id, p.totalPaid]));
  const extensionMap = new Map<string, number[]>(extensionAgg.map((e) => [e._id, e.amounts]));
  const ledgerMap = new Map<string, number>();
  const balanceMap = new Map<string, LedgerBalance>();
  for (const l of ledgerAgg) {
    const small = Number(l.small ?? 0);
    const big = Number(l.big ?? 0);
    const hybrid = Number(l.hybrid ?? 0);
    const unclassified = Number(l.unclassified ?? 0);
    const id = String(l._id);
    ledgerMap.set(id, small + big + hybrid + unclassified);
    balanceMap.set(id, toBalance(Math.max(0, small), Math.max(0, big), Math.max(0, hybrid), Math.max(0, unclassified)));
  }
  const rentBalanceMap = new Map<string, GrnTabRentSummary>();
  const orderedAllIds: string[] = [];
  const activeIds: string[] = [];
  const partialIds: string[] = [];
  const pendingPaymentIds: string[] = [];
  const closedIds: string[] = [];
  const mergedIds: string[] = [];
  const zeroBalanceIdsToClose: string[] = [];

  for (const grn of facilityGrns) {
    orderedAllIds.push(grn.id);
    const isMergedSource = Boolean(grn.mergedIntoGrnId || grn.mergedIntoGrnNumber);
    const isMergedTarget = Boolean(grn.remarks && grn.remarks.includes('[MERGE RECEIVED'));
    const isMerged = isMergedSource || isMergedTarget;
    const delivered = deliveredMap.get(grn.id) ?? 0;
    const rawLedger = ledgerMap.get(grn.id);
    const closing = isMergedSource
      ? 0
      : (rawLedger !== undefined && rawLedger >= 0 ? rawLedger : Math.max(0, grn.bags - delivered));

    if (needFinanceAggs) {
      const effectiveLiability = computeGrnTabLiability({
        rentType: grn.rentType,
        inwardDate: grn.date,
        bags: grn.bags,
        rentAmount: grn.rentAmount,
        outwardRentCharges: rentChargeMap.get(grn.id) ?? 0,
        outwardHamali: billed.get(grn.id)?.outwardHamali,
        settlementHamali: billed.get(grn.id)?.settlementHamali,
        transferCharges: transferChargeMap.get(grn.id) ?? 0,
        sortCharges: sortChargeMap.get(grn.id) ?? 0,
        mergeCharges: mergeChargeMap.get(grn.id) ?? 0,
        repackCharges: repackChargeMap.get(grn.id) ?? 0,
        extensionAmounts: extensionMap.get(grn.id),
        hamaliRate: grn.hamaliRate,
        hamaliAmount: grn.hamaliAmount,
      });
      const remainingLiability = Math.max(0, Number((effectiveLiability - (paymentMap.get(grn.id) ?? 0)).toFixed(2)));
      rentBalanceMap.set(grn.id, {
        remainingBalance: remainingLiability,
        paymentStatus: remainingLiability === 0 ? 'Settled' : 'Not Settled',
      });
      if (remainingLiability > 0 && (delivered > 0 || (repackChargeMap.get(grn.id) ?? 0) > 0)) {
        pendingPaymentIds.push(grn.id);
      }
      if (includeCounts && ((isMergedSource && closing === 0) || (closing === 0 && remainingLiability === 0)) && grn.status !== 'CLOSED') {
        zeroBalanceIdsToClose.push(grn.id);
      }
    }

    if (isMerged && closing > 0 && grn.status !== 'CLOSED') mergedIds.push(grn.id);
    if (grn.status === 'CLOSED' || closing === 0 || isMergedSource) {
      closedIds.push(grn.id);
      continue;
    }
    if (delivered === 0 && closing > 0) activeIds.push(grn.id);
    else if (closing > 0) partialIds.push(grn.id);
  }

  if (zeroBalanceIdsToClose.length > 0) {
    try {
      await GrnModel.updateMany(
        { id: { $in: zeroBalanceIdsToClose }, status: { $ne: 'CLOSED' } },
        { $set: { status: 'CLOSED', updatedAt: new Date() } },
      );
    } catch (err: unknown) {
      logger.warn('GRN zero-balance status sync failed', {
        facilityId,
        count: zeroBalanceIdsToClose.length,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  const counts = includeCounts
    ? {
        all: facilityGrns.length,
        active: activeIds.length,
        partial: partialIds.length,
        pendingPayment: pendingPaymentIds.length,
        closed: closedIds.length,
        merged: mergedIds.length,
      }
    : { all: 0, active: 0, partial: 0, pendingPayment: 0, closed: 0, merged: 0 };

  const tabMap: Partial<Record<GrnProfileTab, string[]>> = {
    ACTIVE: activeIds, PARTIAL: partialIds, PENDING_PAYMENT: pendingPaymentIds, CLOSED: closedIds, MERGED: mergedIds,
  };
  return {
    targetIds: selectedTab && selectedTab !== 'ALL' ? tabMap[selectedTab] : undefined,
    orderedAllIds,
    counts,
    deliveredMap,
    rentBalanceMap,
    ledgerMap,
    balanceMap,
  };
}
