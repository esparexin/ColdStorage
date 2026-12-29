import type {
  CorrectGrnInput,
  CreateGrnInput,
  Grn,
  GrnAcknowledgement,
  GrnMergeInInfo,
  GrnMovementHistory,
  GrnQuery,
  GrnStatusCounts,
  UpdateGrnLoanStatusInput,
} from '@cold-storage/contracts';
import { canCalculateAuthoritativeRent, calculateRentAmount, hybridNetRate, isHybridBagCategory, resolveActiveGrnRateType, resolveControllerRentType, resolveHybridAgreement, resolveRunningStorageRates } from '@cold-storage/contracts';
import { CommodityRateModel } from '../../database/models/commodity-rate.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { type LedgerBalance, readLedgerBalance, readLedgerBalanceMany, readLedgerNetDelivered, readLedgerStockSnapshotsMany } from '../inventory/ledger-balance.js';
import { getGrnMovementHistory } from '../common/grn-movement-history.js';
import { toGrnAcknowledgement, toGrnEntity } from './grn.mappers.js';
import { createGrn, type CreateGrnOptions } from './handlers/create-grn.handler.js';
import { correctGrn } from './handlers/update-grn.handler.js';
import { updateGrnLoanStatus } from './handlers/update-grn-loan-status.handler.js';
import { enterGrnTabMutationBarrier } from './grn-tab-agg.helper.js';
import { resolveGrnFacilityTabSummaries } from './grn-tab-query.helper.js';
import {
  buildGrnListFilter,
  computeGrnClosingBags,
  fetchGrnDocsByOrderedIds,
  hasExtraGrnListFilter,
} from './grn-list-query.helper.js';
import {
  fetchPagedGrnDocs,
  readDeliveredBagsByGrnIds,
  readFacilityStockStatusSummary,
  readMergeInMapForDocs,
} from './grn-stock-query.helper.js';

const EMPTY_TAB_COUNTS = { all: 0, active: 0, partial: 0, pendingPayment: 0, closed: 0, merged: 0 };

// Reprice only the read model. No bill, payment or saved movement snapshot changes at rollover.
export async function projectActiveRent(items: Grn[], balances: Map<string, LedgerBalance>): Promise<Grn[]> {
  const open = items.filter(g => (isHybridBagCategory(g.bagType) || g.activeMovementId != null || g.activeNetRent != null || g.completedRentThrough != null) && g.status === 'OPEN' && (g.closingBags ?? 0) > 0);
  if (!open.length) return items;
  const asOfDate = new Date();
  const ids = [...new Set(open.map(g => g.commodityId))];
  const docs = await CommodityRateModel.find({ commodityId: { $in: ids }, isActive: true }).lean().exec();
  const rates = new Map(docs.map(d => [d.commodityId + '/' + d.rentType, d]));
  for (const g of open) {
    const bal = balances.get(g.id);
    if (!bal || bal.total !== g.closingBags) continue;
    const rentType = resolveActiveGrnRateType({ rentType: g.rentType, inwardDate: g.date, asOfDate });
    const doc = rates.get(g.commodityId + '/' + resolveControllerRentType(rentType));
    const hybrid = isHybridBagCategory(g.bagType);
    const agree = hybrid ? resolveHybridAgreement(g) : undefined;
    const grossHybrid = agree ? ((rentType === 'Monthly' ? agree.monthlyRate : agree.seasonalRate) ?? agree.flatRate) : null;
    const hybridHamali = g.activeHamaliRate ?? g.hamaliRate ?? 0;
    const manual = hybrid && grossHybrid && grossHybrid > hybridHamali ? hybridNetRate(grossHybrid, hybridHamali) : undefined;
    const pair = hybrid ? undefined : resolveRunningStorageRates(g, asOfDate, doc);
    if (hybrid ? manual == null : !pair) { g.activeNetRent = null; continue; }
    const auth = canCalculateAuthoritativeRent({
      bagType: g.bagType, bags: bal.total, smallBags: bal.smallBags, bigBags: bal.bigBags,
      isCompositionVerified: g.isCompositionVerified, bagPrice: manual ?? g.bagPrice ?? null,
      smallBagPrice: pair?.small ?? g.smallBagPrice ?? null, bigBagPrice: pair?.big ?? g.bigBagPrice ?? null,
    });
    if (!auth.canCalculate) { g.activeNetRent = null; continue; }
    g.activeNetRent = calculateRentAmount({
      rentType, bags: bal.total, bagType: g.bagType, smallBags: bal.smallBags, bigBags: bal.bigBags,
      smallBagPrice: pair?.small, bigBagPrice: pair?.big,
      bagPrice: manual ?? undefined,
    });
  }
  return items;
}

export class GrnService {
  public async createGrn(
    facilityId: string,
    input: CreateGrnInput,
    userId: string,
    opts?: CreateGrnOptions,
  ): Promise<{ grn: Grn; acknowledgement: GrnAcknowledgement }> {
    const done = enterGrnTabMutationBarrier();
    try { return await createGrn(facilityId, input, userId, opts); } finally { done(); }
  }

  /** Authorized receipt correction; audits the before/after state. */
  public async correctGrn(
    facilityId: string,
    grnId: string,
    input: CorrectGrnInput,
    userId: string,
  ): Promise<Grn> {
    const done = enterGrnTabMutationBarrier();
    try { return await correctGrn(facilityId, grnId, input, userId); } finally { done(); }
  }

  /** Update loan/pledge status for inward consignment with audit trail */
  public async updateLoanStatus(
    facilityId: string,
    grnId: string,
    input: UpdateGrnLoanStatusInput,
    userId: string,
  ): Promise<Grn> {
    const done = enterGrnTabMutationBarrier();
    try { return await updateGrnLoanStatus(facilityId, grnId, input, userId); } finally { done(); }
  }

  public async getGrnById(id: string): Promise<Grn | null> {
    const doc = await GrnModel.findOne({ id }).lean().exec();
    if (!doc) return null;
    const [netDelivered, balance] = await Promise.all([
      readLedgerNetDelivered(doc.facilityId, id),
      readLedgerBalance(doc.facilityId, id),
    ]);
    const closing = balance.total > 0 || doc.bags === 0 ? balance.total : Math.max(0, doc.bags - netDelivered.total);
    const entity = toGrnEntity(doc, { netDeliveredBags: netDelivered.total, closingBags: closing });
    await projectActiveRent([entity], new Map([[id, balance]]));
    return entity;
  }

  public async getAcknowledgementByGrnId(id: string): Promise<GrnAcknowledgement | null> {
    const grn = await this.getGrnById(id);
    return grn ? toGrnAcknowledgement(grn) : null;
  }

  public async listGrns(
    facilityId: string,
    query: GrnQuery,
  ): Promise<{
    items: Grn[];
    total: number;
    page: number;
    limit: number;
    counts: typeof EMPTY_TAB_COUNTS;
    statusCounts?: GrnStatusCounts;
    mergeInMap?: Record<string, GrnMergeInInfo>;
  }> {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(500, Math.max(1, query.limit || 20));
    const skip = (page - 1) * limit;
    const noExtraFilter = !hasExtraGrnListFilter(query);
    const isDateSort = !query.sortBy || query.sortBy === 'date';

    // Direct DB-level path for Stock, Bonds, or lightweight ALL/unset includeCounts=false queries.
    if ((!query.tab || query.tab === 'ALL') && (query.isBondForLoan !== undefined || query.includeStockMeta || query.includeCounts === false)) {
      const stockSummary = query.includeStockMeta
        ? await readFacilityStockStatusSummary(facilityId, readLedgerBalanceMany)
        : undefined;
      const stockTargetIds = stockSummary && query.status
        ? (query.status === 'OPEN' ? stockSummary.openIds : stockSummary.closedIds)
        : undefined;
      const { docs, total } = stockSummary && noExtraFilter && isDateSort
        ? await fetchGrnDocsByOrderedIds(facilityId, stockTargetIds ?? stockSummary.orderedAllIds, skip, limit, query.sortDir)
        : await fetchPagedGrnDocs({
            facilityId, filter: buildGrnListFilter(facilityId, query, stockTargetIds), skip, limit, sortBy: query.sortBy, sortDir: query.sortDir,
            closingMap: stockSummary ? new Map(Array.from(stockSummary.balances.entries(), ([k, v]) => [k, v.total])) : undefined,
            loadBalancesMany: readLedgerBalanceMany,
          });

      const grnIds = docs.map((d) => d.id);
      const [snapshots, deliveredMap, mergeInMap] = stockSummary
        ? await Promise.all([null, readDeliveredBagsByGrnIds(facilityId, grnIds), readMergeInMapForDocs(facilityId, docs)])
        : await Promise.all([readLedgerStockSnapshotsMany(facilityId, grnIds), null, undefined]);
      const balances = stockSummary
        ? stockSummary.balances
        : new Map(Array.from(snapshots?.entries() ?? [], ([k, v]) => [k, v.balance]));

      const items = await projectActiveRent(docs.map((d) => {
        const netDelivered = stockSummary ? (deliveredMap?.get(d.id) ?? 0) : (snapshots?.get(d.id)?.netDelivered.total ?? 0);
        const isMergedSource = Boolean(d.mergedIntoGrnId || d.mergedIntoGrnNumber);
        const closing = computeGrnClosingBags(isMergedSource, balances.get(d.id)?.total, d.bags, netDelivered);
        const entity = toGrnEntity(d, { netDeliveredBags: netDelivered, closingBags: closing });
        return query.includeStockMeta && closing <= 0 ? { ...entity, status: 'CLOSED' as const } : entity;
      }), balances);
      return {
        items, total, page, limit, counts: EMPTY_TAB_COUNTS,
        ...(stockSummary ? { statusCounts: stockSummary.counts } : {}),
        ...(mergeInMap ? { mergeInMap } : {}),
      };
    }

    const tabResolution = await resolveGrnFacilityTabSummaries(facilityId, query.tab, { includeCounts: query.includeCounts });
    const orderedIds = tabResolution.targetIds ?? tabResolution.orderedAllIds;
    const { docs, total } = noExtraFilter && isDateSort && !(query.status && tabResolution.targetIds === undefined)
      ? await fetchGrnDocsByOrderedIds(facilityId, orderedIds, skip, limit, query.sortDir)
      : tabResolution.targetIds && tabResolution.targetIds.length === 0
        ? { docs: [], total: 0 }
        : await fetchPagedGrnDocs({
            facilityId, filter: buildGrnListFilter(facilityId, query, tabResolution.targetIds),
            skip, limit, sortBy: query.sortBy, sortDir: query.sortDir,
            deliveredMap: tabResolution.deliveredMap, closingMap: tabResolution.ledgerMap,
            loadBalancesMany: readLedgerBalanceMany,
          });

    const pageBalances = new Map<string, LedgerBalance>();
    const mapped = docs.map((d) => {
      const netDelivered = tabResolution.deliveredMap.get(d.id) ?? 0;
      const isMergedSource = Boolean(d.mergedIntoGrnId || d.mergedIntoGrnNumber);
      const closing = computeGrnClosingBags(isMergedSource, tabResolution.ledgerMap.get(d.id), d.bags, netDelivered);
      const remaining = tabResolution.remainingBalanceMap.get(d.id);
      const bal = tabResolution.getBalanceForGrn(d.id);
      if (bal) pageBalances.set(d.id, bal);
      return toGrnEntity(d, {
        netDeliveredBags: netDelivered, closingBags: closing,
        rentPaymentStatus: remaining === undefined ? undefined : remaining === 0 ? 'Settled' : 'Not Settled',
        rentRemainingBalance: remaining,
      });
    });

    return { items: await projectActiveRent(mapped, pageBalances), total, page, limit, counts: tabResolution.counts };
  }

  public async resolveFacilityIdForGrn(grnId: string): Promise<string | null> {
    const doc = await GrnModel.findOne({ id: grnId }).select('facilityId').lean().exec();
    return doc ? doc.facilityId : null;
  }

  /**
   * Informational GR Number guidance for the Inward form.
   *
   * The GR Number is entered manually and is not sequence-enforced, so this is guidance only:
   * `lastCreatedGrn` is the highest four-digit GR Number already present in the facility and
   * `nextGrn` is one above it. Legacy `GRN-26-27-NNNN` values are not four-digit GR Numbers and
   * are deliberately excluded from both figures.
   */
  public async getGrnNumberGuidance(
    facilityId: string,
  ): Promise<{ lastCreatedGrn: string | null; nextGrn: string }> {
    const doc = await GrnModel.findOne({ facilityId, grnNumber: /^\d{4}$/ }, null, { sort: { grnNumber: -1 } })
      .select('grnNumber').lean().exec();

    const lastCreatedGrn = doc?.grnNumber ?? null;
    if (!lastCreatedGrn) {
      return { lastCreatedGrn: null, nextGrn: '0001' };
    }
    const next = Number(lastCreatedGrn) + 1;
    return {
      lastCreatedGrn,
      nextGrn: next > 9999 ? '9999' : String(next).padStart(4, '0'),
    };
  }

  public async getGrnMovementHistory(
    facilityId: string,
    grnId: string,
  ): Promise<GrnMovementHistory | null> {
    return getGrnMovementHistory(facilityId, grnId);
  }
}

export const grnService = new GrnService();
