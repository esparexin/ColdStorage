import { isSeparateRentBill, type DeliveryChallan, type DeliveryQuery } from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { RentPaymentModel } from '../../../database/models/rent-payment.model.js';
import { readLedgerBalanceMany, type LedgerBalance } from '../../inventory/ledger-balance.js';
import { toChallanEntity } from '../delivery.mappers.js';
import { reconcileDeliveriesWithPayments, type ReconciledDeliveryPayment } from '../handlers/delivery-settlement-reconciliation.helper.js';
import {
  buildDeliveryBaseFilter, deriveChallanPaymentFields,
  matchesDeliveryDerivedFilters, matchesLightDeliveryTab,
} from './delivery-filter.helper.js';

export { getDeliverySummary } from './delivery-summary.helper.js';

function groupByGrnId<T extends { grnId: string }>(docs: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const doc of docs) {
    const list = map.get(doc.grnId);
    if (list) list.push(doc);
    else map.set(doc.grnId, [doc]);
  }
  return map;
}

async function resolvePriorObligationForRepack(
  facilityId: string,
  grnId: string,
  challans: Array<{ id: string; billScope?: string | null }>,
): Promise<number> {
  if (!challans.some(isSeparateRentBill)) return 0;
  const grnDoc = await GrnModel.findOne({ id: grnId, facilityId }).select('rentAmount').lean().exec();
  return grnDoc && (grnDoc.rentAmount ?? 0) > 0 ? (grnDoc.rentAmount ?? 0) : 0;
}

export async function getDeliveryById(
  facilityId: string,
  deliveryId: string,
): Promise<DeliveryChallan | null> {
  const doc = await DeliveryChallanModel.findOne({ id: deliveryId, facilityId }).lean().exec();
  if (!doc) return null;
  const entity = toChallanEntity(doc);
  const [allChallans, paymentDocs] = await Promise.all([
    DeliveryChallanModel.find({ facilityId, grnId: doc.grnId, status: 'ISSUED' })
      .select('id grnId challanNumber gpNumber rentCharge date createdAt billScope')
      .lean()
      .exec(),
    RentPaymentModel.find({ facilityId, grnId: doc.grnId })
      .select('id grnId deliveryId challanNumber gpNumber amountPaid paymentDate createdAt')
      .sort({ paymentDate: 1, createdAt: 1 })
      .lean()
      .exec(),
  ]);
  const prior = await resolvePriorObligationForRepack(facilityId, doc.grnId, allChallans);
  const reconciliationMap = reconcileDeliveriesWithPayments(allChallans, paymentDocs, {
    priorNonChallanObligation: prior,
  });
  return { ...entity, ...deriveChallanPaymentFields(doc.rentCharge, reconciliationMap.get(doc.id)) };
}

interface DeliveryEnrichContext {
  grnMap: Map<string, { id: string; bags: number; rentAmount?: number | null }>;
  balanceMap: Map<string, LedgerBalance>;
  settledGrnSet: Set<string>;
  reconciliationMap: Map<string, ReconciledDeliveryPayment>;
}

async function loadDeliveryEnrichContext(
  facilityId: string,
  docs: Array<{ grnId: string; rentCharge?: number | null }>,
  preloadedBalanceMap?: Map<string, LedgerBalance>,
): Promise<DeliveryEnrichContext> {
  const grnIds = Array.from(new Set(docs.map((d) => d.grnId)));
  const zeroChargeGrnIds = Array.from(new Set(docs.filter((d) => (d.rentCharge ?? 0) === 0).map((d) => d.grnId)));
  const [grnDocs, balanceMap, paymentDocs, allGrnChallans, zeroRentSummaries] = await Promise.all([
    GrnModel.find({ id: { $in: grnIds }, facilityId }).select('id bags rentAmount').lean().exec(),
    preloadedBalanceMap ? Promise.resolve(preloadedBalanceMap) : readLedgerBalanceMany(facilityId, grnIds),
    RentPaymentModel.find({ facilityId, grnId: { $in: grnIds } })
      .select('id grnId deliveryId challanNumber gpNumber amountPaid paymentDate createdAt')
      .sort({ paymentDate: 1, createdAt: 1 })
      .lean()
      .exec(),
    DeliveryChallanModel.find({ facilityId, grnId: { $in: grnIds }, status: 'ISSUED' })
      .select('id grnId challanNumber gpNumber rentCharge date createdAt billScope')
      .lean()
      .exec(),
    zeroChargeGrnIds.length > 0
      ? import('../../rent/rent.service.js').then(({ rentService }) =>
          rentService.getRentSummariesForFacility(facilityId, zeroChargeGrnIds),
        )
      : Promise.resolve([]),
  ]);

  const grnMap = new Map(grnDocs.map((g) => [g.id, g]));
  const paymentsByGrn = groupByGrnId(paymentDocs);
  const challansByGrn = groupByGrnId(allGrnChallans);
  const settledGrnSet = new Set(
    zeroRentSummaries.filter((r) => r.paymentStatus === 'Settled').map((r) => r.grnId),
  );
  const reconciliationMap = new Map<string, ReconciledDeliveryPayment>();
  for (const grnId of grnIds) {
    const grn = grnMap.get(grnId);
    const prior = grn && (grn.rentAmount ?? 0) > 0 ? (grn.rentAmount ?? 0) : 0;
    const recon = reconcileDeliveriesWithPayments(
      challansByGrn.get(grnId) ?? [],
      paymentsByGrn.get(grnId) ?? [],
      { priorNonChallanObligation: prior },
    );
    for (const [delId, val] of recon.entries()) reconciliationMap.set(delId, val);
  }
  return { grnMap, balanceMap, settledGrnSet, reconciliationMap };
}

function applyDeliveryEnrichment(
  docs: Array<Record<string, unknown> & { id: string; grnId: string; rentCharge?: number | null }>,
  ctx: DeliveryEnrichContext,
): DeliveryChallan[] {
  return docs.map((d) => {
    const entity = toChallanEntity(d);
    const grn = ctx.grnMap.get(d.grnId);
    const bal = ctx.balanceMap.get(d.grnId);
    return {
      ...entity,
      originalBags: grn ? grn.bags : undefined,
      remainingSmallBags: bal ? bal.smallBags : undefined,
      remainingBigBags: bal ? bal.bigBags : undefined,
      remainingTotalBags: bal ? bal.total : undefined,
      ...deriveChallanPaymentFields(d.rentCharge, ctx.reconciliationMap.get(d.id), ctx.settledGrnSet.has(d.grnId)),
    };
  });
}

async function fetchOrderedPageDocs(
  facilityId: string,
  pageIds: string[],
): Promise<Array<Record<string, unknown> & { id: string; grnId: string; rentCharge?: number | null }>> {
  if (pageIds.length === 0) return [];
  const rawDocs = await DeliveryChallanModel.find({ facilityId, id: { $in: pageIds } }).lean().exec();
  const byId = new Map(rawDocs.map((d) => [d.id, d]));
  return pageIds
    .map((id) => byId.get(id))
    .filter((d): d is NonNullable<typeof d> => d !== undefined);
}

export async function listDeliveries(
  facilityId: string,
  query: DeliveryQuery,
): Promise<{ items: DeliveryChallan[]; total: number; page: number; limit: number }> {
  const filter = buildDeliveryBaseFilter(facilityId, query);
  const skip = (query.page - 1) * query.limit;
  const requiresDerivedFilter = Boolean((query.tab && query.tab !== 'ALL') || query.rentStatus);

  if (!requiresDerivedFilter) {
    const [docs, total] = await Promise.all([
      DeliveryChallanModel.find(filter).sort({ date: -1, createdAt: -1 }).skip(skip).limit(query.limit).lean().exec(),
      DeliveryChallanModel.countDocuments(filter).exec(),
    ]);
    if (docs.length === 0) return { items: [], total, page: query.page, limit: query.limit };
    const ctx = await loadDeliveryEnrichContext(facilityId, docs);
    return { items: applyDeliveryEnrichment(docs, ctx), total, page: query.page, limit: query.limit };
  }

  // Bag-only ACTIVE/CLOSED filters only depend on per-GRN remaining balance, so filter light IDs before hydrating.
  if (!query.rentStatus && (query.tab === 'ACTIVE' || query.tab === 'CLOSED')) {
    const lightDocs = await DeliveryChallanModel.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .select('id grnId status')
      .lean()
      .exec();
    if (lightDocs.length === 0) return { items: [], total: 0, page: query.page, limit: query.limit };
    const uniqueGrnIds = Array.from(new Set(lightDocs.map((d) => d.grnId)));
    const balanceMap = await readLedgerBalanceMany(facilityId, uniqueGrnIds);
    const matchingIds: string[] = [];
    for (const d of lightDocs) {
      if (matchesLightDeliveryTab(d.status, balanceMap.get(d.grnId)?.total, query.tab)) matchingIds.push(d.id);
    }
    const pageIds = matchingIds.slice(skip, skip + query.limit);
    const pageDocs = await fetchOrderedPageDocs(facilityId, pageIds);
    if (pageDocs.length === 0) return { items: [], total: matchingIds.length, page: query.page, limit: query.limit };
    const ctx = await loadDeliveryEnrichContext(facilityId, pageDocs, balanceMap);
    return { items: applyDeliveryEnrichment(pageDocs, ctx), total: matchingIds.length, page: query.page, limit: query.limit };
  }

  const lightDocs = await DeliveryChallanModel.find(filter)
    .sort({ date: -1, createdAt: -1 })
    .select('id grnId status rentCharge')
    .lean()
    .exec();
  if (lightDocs.length === 0) return { items: [], total: 0, page: query.page, limit: query.limit };
  const ctx = await loadDeliveryEnrichContext(facilityId, lightDocs);
  const matchingIds: string[] = [];
  for (const d of lightDocs) {
    const paymentFields = deriveChallanPaymentFields(d.rentCharge, ctx.reconciliationMap.get(d.id), ctx.settledGrnSet.has(d.grnId));
    const bal = ctx.balanceMap.get(d.grnId);
    if (
      matchesDeliveryDerivedFilters(
        { status: d.status, remainingTotalBags: bal?.total, rentCharge: d.rentCharge ?? undefined, ...paymentFields },
        query.tab,
        query.rentStatus,
      )
    ) {
      matchingIds.push(d.id);
    }
  }
  const pageDocs = await fetchOrderedPageDocs(facilityId, matchingIds.slice(skip, skip + query.limit));
  return { items: applyDeliveryEnrichment(pageDocs, ctx), total: matchingIds.length, page: query.page, limit: query.limit };
}

export async function listDeliveriesForGrn(
  facilityId: string,
  grnId: string,
): Promise<DeliveryChallan[]> {
  const [docs, paymentDocs] = await Promise.all([
    DeliveryChallanModel.find({ facilityId, grnId }).sort({ date: -1, createdAt: -1 }).lean().exec(),
    RentPaymentModel.find({ facilityId, grnId })
      .select('id grnId deliveryId challanNumber gpNumber amountPaid paymentDate createdAt')
      .sort({ paymentDate: 1, createdAt: 1 })
      .lean()
      .exec(),
  ]);

  const issuedDocs = docs.filter((d) => d.status === 'ISSUED');
  const prior = await resolvePriorObligationForRepack(facilityId, grnId, issuedDocs);
  const reconciliationMap = reconcileDeliveriesWithPayments(issuedDocs, paymentDocs, {
    priorNonChallanObligation: prior,
  });

  return docs.map((d) => ({
    ...toChallanEntity(d),
    ...deriveChallanPaymentFields(d.rentCharge, reconciliationMap.get(d.id)),
  }));
}

export async function resolveFacilityIdForDelivery(deliveryId: string): Promise<string | null> {
  const doc = await DeliveryChallanModel.findOne({ id: deliveryId }).select('facilityId').lean().exec();
  return doc?.facilityId ?? null;
}
