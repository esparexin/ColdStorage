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
import { fetchGrnTabAggregations, runGrnTabSingleFlight } from './grn-tab-agg.helper.js';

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
  remainingBalanceMap: Map<string, number>;
  ledgerMap: Map<string, number>;
  getBalanceForGrn: (id: string) => LedgerBalance | undefined;
}

export async function resolveGrnFacilityTabSummaries(
  facilityId: string,
  selectedTab?: GrnProfileTab,
  options?: { includeCounts?: boolean },
): Promise<GrnFacilityTabResolution> {
  const key = `${facilityId}:${selectedTab ?? 'ALL'}:${options?.includeCounts !== false ? '1' : '0'}`;
  return runGrnTabSingleFlight(key, () => computeGrnFacilityTabSummaries(facilityId, selectedTab, options));
}

async function computeGrnFacilityTabSummaries(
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
    .lean()
    .exec();

  const scopedIds = !includeCounts && selectedTab === 'MERGED' ? facilityGrns.map((g) => g.id) : null;
  const [deliveryAgg, paymentAgg, extensionAgg, ledgerAgg] = await fetchGrnTabAggregations({
    facilityId,
    needDeliveryAgg,
    needFinanceAggs,
    scopedIds,
  });

  const deliveredMap = new Map<string, number>();
  const billed = new Map<string, (typeof deliveryAgg)[number]>();
  for (const d of deliveryAgg) {
    deliveredMap.set(d._id, d.totalDelivered);
    billed.set(d._id, d);
  }
  const paymentMap = new Map<string, number>(paymentAgg.map((p) => [p._id, p.totalPaid]));
  const extensionMap = new Map<string, number[]>(extensionAgg.map((e) => [e._id, e.amounts]));
  const ledgerMap = new Map<string, number>();
  const rawLedgerMap = new Map<string, (typeof ledgerAgg)[number]>();
  for (const l of ledgerAgg) {
    const id = String(l._id);
    rawLedgerMap.set(id, l);
    ledgerMap.set(id, Number(l.small ?? 0) + Number(l.big ?? 0) + Number(l.hybrid ?? 0) + Number(l.unclassified ?? 0));
  }
  const remainingBalanceMap = new Map<string, number>();
  const collectAllIds = !selectedTab || selectedTab === 'ALL';
  const orderedAllIds: string[] = [];
  const activeIds: string[] = [];
  const partialIds: string[] = [];
  const pendingPaymentIds: string[] = [];
  const closedIds: string[] = [];
  const mergedIds: string[] = [];
  const zeroBalanceIdsToClose: string[] = [];

  for (const grn of facilityGrns) {
    if (collectAllIds) orderedAllIds.push(grn.id);
    const isMergedSource = Boolean(grn.mergedIntoGrnId || grn.mergedIntoGrnNumber);
    const isMergedTarget = Boolean(grn.remarks && grn.remarks.includes('[MERGE RECEIVED'));
    const isMerged = isMergedSource || isMergedTarget;
    const bill = billed.get(grn.id);
    const delivered = bill?.totalDelivered ?? 0;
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
        outwardRentCharges: bill?.totalRentCharge ?? 0,
        outwardHamali: bill?.outwardHamali,
        settlementHamali: bill?.settlementHamali,
        transferCharges: bill?.totalTransferCharge ?? 0,
        sortCharges: bill?.totalSortCharge ?? 0,
        mergeCharges: bill?.totalMergeCharge ?? 0,
        repackCharges: bill?.totalRepackCharge ?? 0,
        extensionAmounts: extensionMap.get(grn.id),
        hamaliRate: grn.hamaliRate,
        hamaliAmount: grn.hamaliAmount,
      });
      const remainingLiability = Math.max(0, Number((effectiveLiability - (paymentMap.get(grn.id) ?? 0)).toFixed(2)));
      remainingBalanceMap.set(grn.id, remainingLiability);
      if (remainingLiability > 0 && (delivered > 0 || (bill?.totalRepackCharge ?? 0) > 0)) {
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
    remainingBalanceMap,
    ledgerMap,
    getBalanceForGrn: (id: string) => {
      const l = rawLedgerMap.get(id);
      if (!l) return undefined;
      return toBalance(
        Math.max(0, Number(l.small ?? 0)),
        Math.max(0, Number(l.big ?? 0)),
        Math.max(0, Number(l.hybrid ?? 0)),
        Math.max(0, Number(l.unclassified ?? 0)),
      );
    },
  };
}
