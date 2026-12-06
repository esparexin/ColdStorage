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
import { GrnModel } from '../../database/models/grn.model.js';
import { readLedgerBalance, readLedgerBalanceMany, readLedgerNetDelivered } from '../inventory/ledger-balance.js';
import { getGrnMovementHistory } from '../common/grn-movement-history.js';
import { toGrnAcknowledgement, toGrnEntity } from './grn.mappers.js';
import { createGrn, type CreateGrnOptions } from './handlers/create-grn.handler.js';
import { correctGrn } from './handlers/update-grn.handler.js';
import { updateGrnLoanStatus } from './handlers/update-grn-loan-status.handler.js';
import { resolveGrnFacilityTabSummaries } from './grn-tab-query.helper.js';
import {
  buildGrnListFilter,
  computeGrnClosingBags,
  fetchPagedGrnDocs,
  readDeliveredBagsByGrnIds,
  readFacilityStockStatusSummary,
  readMergeInMapForDocs,
} from './grn-list-query.helper.js';

const EMPTY_TAB_COUNTS = { all: 0, active: 0, partial: 0, pendingPayment: 0, closed: 0, merged: 0 };

export class GrnService {
  public async createGrn(
    facilityId: string,
    input: CreateGrnInput,
    userId: string,
    opts?: CreateGrnOptions,
  ): Promise<{ grn: Grn; acknowledgement: GrnAcknowledgement }> {
    return createGrn(facilityId, input, userId, opts);
  }

  /** Authorized receipt correction; audits the before/after state. */
  public async correctGrn(
    facilityId: string,
    grnId: string,
    input: CorrectGrnInput,
    userId: string,
  ): Promise<Grn> {
    return correctGrn(facilityId, grnId, input, userId);
  }

  /** Update loan/pledge status for inward consignment with audit trail */
  public async updateLoanStatus(
    facilityId: string,
    grnId: string,
    input: UpdateGrnLoanStatusInput,
    userId: string,
  ): Promise<Grn> {
    return updateGrnLoanStatus(facilityId, grnId, input, userId);
  }

  public async getGrnById(id: string): Promise<Grn | null> {
    const doc = await GrnModel.findOne({ id }).lean().exec();
    if (!doc) return null;
    const [netDelivered, balance] = await Promise.all([
      readLedgerNetDelivered(doc.facilityId, id),
      readLedgerBalance(doc.facilityId, id),
    ]);
    const closing = balance.total > 0 || doc.bags === 0 ? balance.total : Math.max(0, doc.bags - netDelivered.total);
    return toGrnEntity(doc, { netDeliveredBags: netDelivered.total, closingBags: closing });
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

    // Direct DB-level path for Stock & Bonds when GRN profile tabs/rent statuses are not requested.
    if (!query.tab && (query.isBondForLoan !== undefined || query.includeStockMeta)) {
      const stockSummary = query.includeStockMeta
        ? await readFacilityStockStatusSummary(facilityId, readLedgerBalanceMany)
        : undefined;
      const stockTargetIds = stockSummary && query.status
        ? (query.status === 'OPEN' ? stockSummary.openIds : stockSummary.closedIds)
        : undefined;
      const filter = buildGrnListFilter(facilityId, query, stockTargetIds);
      const { docs, total } = await fetchPagedGrnDocs({
        facilityId, filter, skip, limit, sortBy: query.sortBy, sortDir: query.sortDir,
        loadBalancesMany: readLedgerBalanceMany,
      });

      const grnIds = docs.map((d) => d.id);
      const [balances, deliveredMap, mergeInMap] = await Promise.all([
        readLedgerBalanceMany(facilityId, grnIds),
        readDeliveredBagsByGrnIds(facilityId, grnIds),
        query.includeStockMeta ? readMergeInMapForDocs(facilityId, docs) : Promise.resolve(undefined),
      ]);

      return {
        items: docs.map((d) => {
          const netDelivered = deliveredMap.get(d.id) ?? 0;
          const bal = balances.get(d.id);
          const isMergedSource = Boolean(d.mergedIntoGrnId || d.mergedIntoGrnNumber);
          const closing = computeGrnClosingBags(isMergedSource, bal?.total, d.bags, netDelivered);
          const entity = toGrnEntity(d, { netDeliveredBags: netDelivered, closingBags: closing });
          return query.includeStockMeta && closing <= 0 ? { ...entity, status: 'CLOSED' as const } : entity;
        }),
        total,
        page,
        limit,
        counts: EMPTY_TAB_COUNTS,
        ...(stockSummary ? { statusCounts: stockSummary.counts } : {}),
        ...(mergeInMap ? { mergeInMap } : {}),
      };
    }

    const tabResolution = await resolveGrnFacilityTabSummaries(facilityId, query.tab);
    const filter = buildGrnListFilter(facilityId, query, tabResolution.targetIds);
    const { docs, total } = await fetchPagedGrnDocs({
      facilityId, filter, skip, limit, sortBy: query.sortBy, sortDir: query.sortDir,
      deliveredMap: tabResolution.deliveredMap, closingMap: tabResolution.ledgerMap,
      loadBalancesMany: readLedgerBalanceMany,
    });

    const grnIds = docs.map((d) => d.id);
    const balances = await readLedgerBalanceMany(facilityId, grnIds);

    return {
      items: docs.map((d) => {
        const netDelivered = tabResolution.deliveredMap.get(d.id) ?? 0;
        const bal = balances.get(d.id);
        const isMergedSource = Boolean(d.mergedIntoGrnId || d.mergedIntoGrnNumber);
        const closing = computeGrnClosingBags(isMergedSource, bal?.total, d.bags, netDelivered);
        const rentBal = tabResolution.rentBalanceMap.get(d.id);
        return toGrnEntity(d, {
          netDeliveredBags: netDelivered,
          closingBags: closing,
          rentPaymentStatus: rentBal?.paymentStatus,
          rentRemainingBalance: rentBal?.remainingBalance,
        });
      }),
      total,
      page,
      limit,
      counts: tabResolution.counts,
    };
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
    const doc = await GrnModel.findOne(
      { facilityId, grnNumber: /^\d{4}$/ },
      null,
      { sort: { grnNumber: -1 } },
    )
      .select('grnNumber')
      .lean()
      .exec();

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
