import mongoose from 'mongoose';
import {
  isHybridBagCategory,
  resolveCommodityRateAtDate,
  resolveControllerRentType,
  resolveEffectiveGrnRentType,
  subscriptionRateGap,
  type BagType,
  type RateVersionSnapshot,
  type RentType,
} from '@cold-storage/contracts';

export type RawDoc = Record<string, unknown>;
export type DbHandle = NonNullable<typeof mongoose.connection.db>;

export const PRESERVED_COLLECTION_NAMES = [
  'customers', 'commodities', 'commodityrates', 'facilities', 'users',
  'roles', 'systemsettings', 'auditlogs', 'counters', 'backuplogs', 'assets', 'groups',
] as const;

export const DEPENDENT_COLLECTION_NAMES = [
  'inventorytransactions', 'rentpayments', 'rentextensions',
  'putawayallocations', 'deliveryreversals', 'deliverychallans', 'internalmovements', 'grns',
] as const;

export interface AffectedGrnSummary {
  id: string;
  grnNumber: string;
  date: string;
  createdAt: string;
  customerName: string;
  commodityId: string;
  bagType: string;
  bags: number;
  status: string;
  mergedIntoGrnId: string | null;
  reasons: string[];
  linkedCounts: Record<'txs' | 'challans' | 'payments' | 'extensions' | 'movements' | 'putaways' | 'reversals', number>;
}

export interface CollectionTarget {
  objectIds: unknown[];
  ids: string[];
  labels: string[];
}

export interface AffectedGrnCascadePlan {
  targetGrns: AffectedGrnSummary[];
  targets: Record<(typeof DEPENDENT_COLLECTION_NAMES)[number], CollectionTarget>;
  preservedCounts: Record<(typeof PRESERVED_COLLECTION_NAMES)[number], number>;
  externalDanglingRefs: string[];
  latestBackup: { id: string; checksum: string | null; storageLocation: string; createdAt: string } | null;
}

export interface PostCleanupIntegrityReport {
  remainingGrns: number;
  orphanRefs: Record<string, number>;
  remainingRateGaps: number;
  remainingLegacyLedgerGrns: number;
  negativeBalanceGrns: string[];
  preservedMatches: boolean;
}

function toRateMap(rateDocs: RawDoc[]): Map<string, { seasonal: RateVersionSnapshot | null; monthly: RateVersionSnapshot | null }> {
  const byCommodity = new Map<string, { seasonal: RateVersionSnapshot | null; monthly: RateVersionSnapshot | null }>();
  for (const r of rateDocs) {
    const cid = String(r.commodityId ?? '');
    const entry = byCommodity.get(cid) ?? { seasonal: null, monthly: null };
    const snap = r as unknown as RateVersionSnapshot;
    if (r.rentType === 'Monthly') entry.monthly = snap;
    if (r.rentType === 'Seasonal') entry.seasonal = snap;
    byCommodity.set(cid, entry);
  }
  return byCommodity;
}

function evaluateGrnReasons(
  g: RawDoc,
  gTxs: RawDoc[],
  ratePair: { seasonal: RateVersionSnapshot | null; monthly: RateVersionSnapshot | null },
  asOfDate: Date,
  explicitSeeds: Set<string>,
): string[] {
  const reasons: string[] = [];
  const grnDate = g.date as Date;
  const rentType = (g.rentType as RentType | undefined) ?? 'Seasonal';
  const effType = resolveEffectiveGrnRentType({ rentType, inwardDate: grnDate, asOfDate: grnDate });
  const ctrlType = resolveControllerRentType(effType);
  const inwardDoc = ctrlType === 'Monthly' ? ratePair.monthly : ratePair.seasonal;
  if (!resolveCommodityRateAtDate(inwardDoc, grnDate)) reasons.push('missing-inward-commodity-rate');
  const gap = subscriptionRateGap({
    date: grnDate, bagType: (g.bagType as BagType | undefined) ?? 'S/B', rentType,
    bagPrice: g.bagPrice as number | null | undefined,
    smallBagPrice: g.smallBagPrice as number | null | undefined,
    bigBagPrice: g.bigBagPrice as number | null | undefined,
    completedRentThrough: g.completedRentThrough as Date | null | undefined,
  }, asOfDate, ratePair);
  if (gap && !reasons.includes(gap)) reasons.push(gap);

  const hasLegacyTx = gTxs.some((t) => {
    if (typeof t.hybridQuantity !== 'number' || typeof t.unclassifiedQuantity !== 'number') return true;
    const bagType = String(g.bagType ?? 'S/B');
    const small = Number(t.smallQuantity ?? 0);
    const big = Number(t.bigQuantity ?? 0);
    if (isHybridBagCategory(bagType) && Number(t.hybridQuantity) === 0 && small + big > 0) return true;
    return bagType === 'S/B' && Number(t.unclassifiedQuantity) === 0 && small > 0 && big === 0;
  });
  if (hasLegacyTx) reasons.push('legacy-unmigrated-4bucket-ledger');
  if (explicitSeeds.has(String(g.id)) && reasons.length === 0) reasons.push('explicit-seed');
  return reasons;
}

export function movementGrnIds(m: RawDoc): string[] {
  const src = Array.isArray(m.sourceGrnIds) ? m.sourceGrnIds.map(String) : [];
  return [...new Set([m.targetGrnId, m.grnId, ...src].filter((v): v is string => typeof v === 'string' && v.length > 0))];
}

function closeMovementGraph(seeds: Set<string>, grns: RawDoc[], movements: RawDoc[]): Set<string> {
  const closed = new Set(seeds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const g of grns) {
      const id = String(g.id);
      const merged = typeof g.mergedIntoGrnId === 'string' ? g.mergedIntoGrnId : null;
      if (!merged) continue;
      if (closed.has(id) && !closed.has(merged)) { closed.add(merged); changed = true; }
      if (closed.has(merged) && !closed.has(id)) { closed.add(id); changed = true; }
    }
    for (const m of movements) {
      const ids = movementGrnIds(m);
      if (ids.some((id) => closed.has(id))) {
        for (const id of ids) { if (!closed.has(id)) { closed.add(id); changed = true; } }
      }
    }
  }
  return closed;
}

function collectTarget(docs: RawDoc[], labelField: string): CollectionTarget {
  return {
    objectIds: docs.map((d) => d._id),
    ids: docs.map((d) => String(d.id ?? d._id)),
    labels: docs.map((d) => String(d[labelField] ?? d.id ?? d._id)),
  };
}

/**
 * Discovers affected legacy GRNs (missing historical rates / unmigrated 4-bucket ledger)
 * and closes their connected InternalMovement / DeliveryChallan dependency graph.
 */
export async function buildAffectedGrnCascadePlan(
  db: DbHandle,
  opts: { seedGrnIds?: string[]; asOfDate?: Date } = {},
): Promise<AffectedGrnCascadePlan> {
  const asOfDate = opts.asOfDate ?? new Date();
  const seedSet = new Set(opts.seedGrnIds ?? []);
  const [grns, rateDocs, txs, challans, movements, payments, extensions, putaways, reversals, backups, preservedEntries] =
    await Promise.all([
      db.collection('grns').find({}).toArray(),
      db.collection('commodityrates').find({}).toArray(),
      db.collection('inventorytransactions').find({}).toArray(),
      db.collection('deliverychallans').find({}).toArray(),
      db.collection('internalmovements').find({}).toArray(),
      db.collection('rentpayments').find({}).toArray(),
      db.collection('rentextensions').find({}).toArray(),
      db.collection('putawayallocations').find({}).toArray(),
      db.collection('deliveryreversals').find({}).toArray(),
      db.collection('backuplogs').find({ status: 'COMPLETED' }).sort({ createdAt: -1 }).limit(1).toArray(),
      Promise.all(PRESERVED_COLLECTION_NAMES.map(async (c) => [c, await db.collection(c).countDocuments({})] as const)),
    ]);

  const ratesByCmd = toRateMap(rateDocs);
  const reasonsById = new Map<string, string[]>();
  const autoSeeds = new Set<string>();
  for (const g of grns) {
    const id = String(g.id);
    const r = evaluateGrnReasons(g, txs.filter((t) => String(t.grnId) === id), ratesByCmd.get(String(g.commodityId)) ?? { seasonal: null, monthly: null }, asOfDate, seedSet);
    reasonsById.set(id, r);
    if (seedSet.size > 0 ? seedSet.has(id) : r.length > 0) autoSeeds.add(id);
  }
  const closure = closeMovementGraph(autoSeeds, grns, movements);
  const targetGrnDocs = grns.filter((g) => closure.has(String(g.id))).sort((a, b) => String(a.grnNumber).localeCompare(String(b.grnNumber)));
  const targetGrnIds = new Set(targetGrnDocs.map((g) => String(g.id)));
  const targetMovements = movements.filter((m) => movementGrnIds(m).some((id) => targetGrnIds.has(id)));
  const targetMovIds = new Set(targetMovements.map((m) => String(m.id)));
  const targetChallans = challans.filter((c) => targetGrnIds.has(String(c.grnId)) || (c.movementId && targetMovIds.has(String(c.movementId))));
  const targetChIds = new Set(targetChallans.map((c) => String(c.id)));
  const targetRefIds = new Set([...targetChIds, ...targetMovIds]);
  const targetTxs = txs.filter((t) => targetGrnIds.has(String(t.grnId)) || targetRefIds.has(String(t.referenceId ?? '')));
  const targetPayments = payments.filter((p) => targetGrnIds.has(String(p.grnId)) || (p.deliveryId && targetChIds.has(String(p.deliveryId))));
  const targetExtensions = extensions.filter((e) => targetGrnIds.has(String(e.grnId)));
  const targetPutaways = putaways.filter((p) => targetGrnIds.has(String(p.grnId)));
  const targetReversals = reversals.filter((r) => targetGrnIds.has(String(r.grnId)) || targetChIds.has(String(r.challanId)));

  const targetGrns: AffectedGrnSummary[] = targetGrnDocs.map((g) => {
    const id = String(g.id);
    const r = reasonsById.get(id) ?? [];
    return {
      id, grnNumber: String(g.grnNumber),
      date: g.date ? new Date(g.date as Date).toISOString().slice(0, 10) : '',
      createdAt: g.createdAt ? new Date(g.createdAt as Date).toISOString().slice(0, 10) : '',
      customerName: String(g.customerName ?? ''), commodityId: String(g.commodityId ?? ''),
      bagType: String(g.bagType ?? 'S/B'), bags: Number(g.bags ?? 0), status: String(g.status ?? ''),
      mergedIntoGrnId: typeof g.mergedIntoGrnId === 'string' ? g.mergedIntoGrnId : null,
      reasons: r.length > 0 ? r : ['connected-movement-graph'],
      linkedCounts: {
        txs: targetTxs.filter((t) => String(t.grnId) === id).length,
        challans: targetChallans.filter((c) => String(c.grnId) === id).length,
        payments: targetPayments.filter((p) => String(p.grnId) === id).length,
        extensions: targetExtensions.filter((e) => String(e.grnId) === id).length,
        movements: targetMovements.filter((m) => movementGrnIds(m).includes(id)).length,
        putaways: targetPutaways.filter((p) => String(p.grnId) === id).length,
        reversals: targetReversals.filter((rev) => String(rev.grnId) === id).length,
      },
    };
  });

  const externalDanglingRefs = [
    ...grns.filter((g) => !targetGrnIds.has(String(g.id)) && g.mergedIntoGrnId && targetGrnIds.has(String(g.mergedIntoGrnId)))
      .map((g) => `grns:${String(g.id)}.mergedIntoGrnId`),
    ...challans.filter((c) => !targetChIds.has(String(c.id)) && targetGrnIds.has(String(c.grnId)))
      .map((c) => `deliverychallans:${String(c.id)}`),
  ];

  const b = backups[0];
  return {
    targetGrns,
    targets: {
      inventorytransactions: collectTarget(targetTxs, 'id'), rentpayments: collectTarget(targetPayments, 'receiptNumber'),
      rentextensions: collectTarget(targetExtensions, 'id'), putawayallocations: collectTarget(targetPutaways, 'id'),
      deliveryreversals: collectTarget(targetReversals, 'id'), deliverychallans: collectTarget(targetChallans, 'challanNumber'),
      internalmovements: collectTarget(targetMovements, 'id'), grns: collectTarget(targetGrnDocs, 'grnNumber'),
    },
    preservedCounts: Object.fromEntries(preservedEntries) as Record<(typeof PRESERVED_COLLECTION_NAMES)[number], number>,
    externalDanglingRefs,
    latestBackup: b ? { id: String(b.id), checksum: (b.checksum as string | null) ?? null, storageLocation: String(b.storageLocation ?? ''), createdAt: b.createdAt ? new Date(b.createdAt as Date).toISOString() : '' } : null,
  };
}
