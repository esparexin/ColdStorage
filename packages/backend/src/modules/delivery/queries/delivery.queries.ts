import { isSeparateRentBill, type DeliveryChallan, type DeliveryQuery } from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { RentPaymentModel } from '../../../database/models/rent-payment.model.js';
import { readLedgerBalanceMany } from '../../inventory/ledger-balance.js';
import { toChallanEntity } from '../delivery.mappers.js';
import {
  reconcileDeliveriesWithPayments,
  type ReconciledDeliveryPayment,
} from '../handlers/delivery-settlement-reconciliation.helper.js';
import { buildDeliveryBaseFilter, matchesDeliveryDerivedFilters } from './delivery-filter.helper.js';

export { getDeliverySummary } from './delivery-summary.helper.js';

async function resolvePriorObligationForRepack(
  facilityId: string,
  grnId: string,
  challans: Array<{ id: string; billScope?: string | null }>,
): Promise<number> {
  if (!challans.some(isSeparateRentBill)) return 0;
  const grnDoc = await GrnModel.findOne({ id: grnId, facilityId })
    .select('rentAmount hamaliAmount')
    .lean()
    .exec();
  return grnDoc && (grnDoc.rentAmount ?? 0) > 0
    ? (grnDoc.rentAmount ?? 0) + (grnDoc.hamaliAmount ?? 0)
    : 0;
}

export async function getDeliveryById(
  facilityId: string,
  deliveryId: string,
): Promise<DeliveryChallan | null> {
  const doc = await DeliveryChallanModel.findOne({ id: deliveryId, facilityId }).lean().exec();
  if (!doc) return null;
  const entity = toChallanEntity(doc);
  const [allChallans, paymentDocs] = await Promise.all([
    DeliveryChallanModel.find({ facilityId, grnId: doc.grnId, status: 'ISSUED' }).lean().exec(),
    RentPaymentModel.find({ facilityId, grnId: doc.grnId }, null, { lean: true })
      .sort({ paymentDate: 1, createdAt: 1 })
      .exec(),
  ]);
  const prior = await resolvePriorObligationForRepack(facilityId, doc.grnId, allChallans);
  const reconciliationMap = reconcileDeliveriesWithPayments(allChallans, paymentDocs, {
    priorNonChallanObligation: prior,
  });
  const recon = reconciliationMap.get(doc.id);
  const deliveryCharge = doc.rentCharge ?? 0;
  const deliveryPaid = recon?.rentTotalPaid ?? 0;
  const deliveryRemaining = recon?.rentRemainingBalance ?? deliveryCharge;
  const deliveryPaymentStatus: 'Settled' | 'Not Settled' =
    recon?.rentPaymentStatus ?? (deliveryCharge > 0 && deliveryRemaining === 0 ? 'Settled' : 'Not Settled');

  return {
    ...entity,
    rentPaymentStatus: deliveryPaymentStatus,
    rentRemainingBalance: deliveryRemaining,
    rentTotalAmount: deliveryCharge,
    rentTotalPaid: deliveryPaid,
  };
}

async function enrichDeliveryChallans(
  facilityId: string,
  docs: Array<Record<string, unknown> & { id: string; grnId: string; rentCharge?: number | null }>,
): Promise<DeliveryChallan[]> {
  if (docs.length === 0) return [];
  const grnIds = Array.from(new Set(docs.map((d) => d.grnId)));
  // Batched rent summaries fix N+1 (F10) and lazy import breaks the
  // delivery->rent static cycle; rentService is loaded only on this path.
  const { rentService } = await import('../../rent/rent.service.js');
  const [grnDocs, balanceMap, allRentSummaries, paymentDocs, allGrnChallans] = await Promise.all([
    GrnModel.find({ id: { $in: grnIds }, facilityId }).lean().exec(),
    readLedgerBalanceMany(facilityId, grnIds),
    rentService.getRentSummariesForFacility(facilityId, grnIds),
    RentPaymentModel.find(
      { facilityId, grnId: { $in: grnIds } },
      null,
      { lean: true },
    )
      .sort({ paymentDate: 1, createdAt: 1 })
      .exec(),
    DeliveryChallanModel.find({ facilityId, grnId: { $in: grnIds }, status: 'ISSUED' }).lean().exec(),
  ]);
  const wanted = new Set(grnIds);

  const paymentsByGrn = new Map<string, typeof paymentDocs>();
  for (const p of paymentDocs) {
    const list = paymentsByGrn.get(p.grnId);
    if (list) list.push(p);
    else paymentsByGrn.set(p.grnId, [p]);
  }

  const challansByGrn = new Map<string, typeof allGrnChallans>();
  for (const c of allGrnChallans) {
    const list = challansByGrn.get(c.grnId);
    if (list) list.push(c);
    else challansByGrn.set(c.grnId, [c]);
  }

  const grnMap = new Map(grnDocs.map((g) => [g.id, g]));
  const rentMap = new Map(
    (allRentSummaries ?? []).filter((r) => wanted.has(r.grnId)).map((r) => [r.grnId, r]),
  );

  const reconciliationMap = new Map<string, ReconciledDeliveryPayment>();
  for (const grnId of grnIds) {
    const grnChallans = challansByGrn.get(grnId) ?? [];
    const grnPayments = paymentsByGrn.get(grnId) ?? [];
    const r = rentMap.get(grnId);
    const prior = r && r.rentAmount > 0 ? r.rentAmount + (r.hamaliShare ?? 0) : 0;
    const recon = reconcileDeliveriesWithPayments(grnChallans, grnPayments, { priorNonChallanObligation: prior });
    for (const [delId, val] of recon.entries()) {
      reconciliationMap.set(delId, val);
    }
  }

  return docs.map((d) => {
    const entity = toChallanEntity(d);
    const grn = grnMap.get(d.grnId);
    const bal = balanceMap.get(d.grnId);
    const rent = rentMap.get(d.grnId);
    const recon = reconciliationMap.get(d.id);

    const deliveryCharge = d.rentCharge ?? 0;
    const deliveryPaid = recon?.rentTotalPaid ?? 0;
    const deliveryRemaining = recon?.rentRemainingBalance ?? Math.max(0, Number((deliveryCharge - deliveryPaid).toFixed(2)));
    const deliveryPaymentStatus: 'Settled' | 'Not Settled' =
      recon?.rentPaymentStatus ??
      (deliveryCharge > 0 && deliveryRemaining === 0
        ? 'Settled'
        : deliveryCharge === 0 && rent && rent.paymentStatus === 'Settled'
          ? 'Settled'
          : 'Not Settled');

    return {
      ...entity,
      originalBags: grn ? grn.bags : undefined,
      remainingSmallBags: bal ? bal.smallBags : undefined,
      remainingBigBags: bal ? bal.bigBags : undefined,
      remainingTotalBags: bal ? bal.total : undefined,
      rentPaymentStatus: deliveryPaymentStatus,
      rentRemainingBalance: deliveryRemaining,
      rentTotalAmount: deliveryCharge,
      rentTotalPaid: deliveryPaid,
    };
  });
}

export async function listDeliveries(
  facilityId: string,
  query: DeliveryQuery,
): Promise<{ items: DeliveryChallan[]; total: number; page: number; limit: number }> {
  const filter = buildDeliveryBaseFilter(facilityId, query);
  const skip = (query.page - 1) * query.limit;
  const requiresDerivedFilter = Boolean((query.tab && query.tab !== 'ALL') || query.rentStatus);

  if (requiresDerivedFilter) {
    const docs = await DeliveryChallanModel.find(filter).sort({ date: -1, createdAt: -1 }).lean().exec();
    const enriched = await enrichDeliveryChallans(facilityId, docs);
    const filtered = enriched.filter((item) =>
      matchesDeliveryDerivedFilters(item, query.tab, query.rentStatus),
    );
    return {
      items: filtered.slice(skip, skip + query.limit),
      total: filtered.length,
      page: query.page,
      limit: query.limit,
    };
  }

  const [docs, total] = await Promise.all([
    DeliveryChallanModel.find(filter).sort({ date: -1, createdAt: -1 }).skip(skip).limit(query.limit).lean().exec(),
    DeliveryChallanModel.countDocuments(filter).exec(),
  ]);

  return {
    items: await enrichDeliveryChallans(facilityId, docs),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function listDeliveriesForGrn(
  facilityId: string,
  grnId: string,
): Promise<DeliveryChallan[]> {
  const [docs, paymentDocs] = await Promise.all([
    DeliveryChallanModel.find({ facilityId, grnId })
      .sort({ date: -1, createdAt: -1 })
      .lean()
      .exec(),
    RentPaymentModel.find({ facilityId, grnId }, null, { lean: true })
      .sort({ paymentDate: 1, createdAt: 1 })
      .exec(),
  ]);

  const issuedDocs = docs.filter((d) => d.status === 'ISSUED');
  const prior = await resolvePriorObligationForRepack(facilityId, grnId, issuedDocs);
  const reconciliationMap = reconcileDeliveriesWithPayments(issuedDocs, paymentDocs, {
    priorNonChallanObligation: prior,
  });

  return docs.map((d) => {
    const entity = toChallanEntity(d);
    const recon = reconciliationMap.get(d.id);
    const deliveryCharge = d.rentCharge ?? 0;
    const deliveryPaid = recon?.rentTotalPaid ?? 0;
    const deliveryRemaining = recon?.rentRemainingBalance ?? deliveryCharge;
    const deliveryPaymentStatus: 'Settled' | 'Not Settled' =
      recon?.rentPaymentStatus ?? (deliveryCharge > 0 && deliveryRemaining === 0 ? 'Settled' : 'Not Settled');

    return {
      ...entity,
      rentPaymentStatus: deliveryPaymentStatus,
      rentRemainingBalance: deliveryRemaining,
      rentTotalAmount: deliveryCharge,
      rentTotalPaid: deliveryPaid,
    };
  });
}

export async function resolveFacilityIdForDelivery(deliveryId: string): Promise<string | null> {
  const doc = await DeliveryChallanModel.findOne({ id: deliveryId })
    .select('facilityId')
    .lean()
    .exec();
  return doc?.facilityId ?? null;
}
