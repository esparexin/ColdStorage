import { createHash } from 'node:crypto';
import type mongoose from 'mongoose';
import { z } from 'zod';
import { movementGrnIds, PRESERVED_COLLECTION_NAMES, type DbHandle, type RawDoc } from './reset-grn-cascade.helper.js';

export const FACILITY_RESET_COLLECTIONS = [
  'inventorytransactions',
  'rentpayments',
  'rentextensions',
  'deliverychallans',
  'internalmovements',
  'grns',
] as const;

export type FacilityResetCollection = (typeof FACILITY_RESET_COLLECTIONS)[number];

const manifestEntrySchema = z.object({
  id: z.string().min(1),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  label: z.string().optional(),
});

const countField = z.number().int().nonnegative();
export const facilityGrnResetManifestSchema = z.object({
  facilityId: z.string().min(1),
  expectedCounts: z.object({
    grns: countField, inventorytransactions: countField, deliverychallans: countField,
    internalmovements: countField, rentpayments: countField, rentextensions: countField,
  }),
  collections: z.object({
    grns: z.array(manifestEntrySchema), inventorytransactions: z.array(manifestEntrySchema),
    deliverychallans: z.array(manifestEntrySchema), internalmovements: z.array(manifestEntrySchema),
    rentpayments: z.array(manifestEntrySchema), rentextensions: z.array(manifestEntrySchema),
  }),
});

export type FacilityGrnResetManifest = z.infer<typeof facilityGrnResetManifestSchema>;

function sortJsonValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toHexString === 'function') return String(obj.toHexString());
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      if (obj[key] !== undefined) sorted[key] = sortJsonValue(obj[key]);
    }
    return sorted;
  }
  return value;
}

/** Computes a deterministic SHA-256 fingerprint of a persisted document excluding `_id` and `__v`. */
export function computeDocumentFingerprint(doc: RawDoc): string {
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) {
    if (k !== '_id' && k !== '__v') clone[k] = v;
  }
  return createHash('sha256').update(JSON.stringify(sortJsonValue(clone))).digest('hex');
}

function docLabel(col: FacilityResetCollection, doc: RawDoc): string | undefined {
  if (col === 'grns') return String(doc.grnNumber ?? '');
  if (col === 'deliverychallans') return String(doc.challanNumber ?? '');
  if (col === 'rentpayments') return String(doc.receiptNumber ?? '');
  return undefined;
}

/** Builds a manifest snapshot for a single facility's GRNs and linked transactional collections. */
export async function buildFacilityGrnManifest(
  db: DbHandle,
  facilityId: string,
): Promise<FacilityGrnResetManifest> {
  const entries = await Promise.all(
    FACILITY_RESET_COLLECTIONS.map(async (col) => {
      const docs = await db.collection(col).find({ facilityId }).sort({ id: 1 }).toArray();
      return [
        col,
        docs.map((d) => ({
          id: String(d.id),
          fingerprint: computeDocumentFingerprint(d),
          ...(docLabel(col, d) ? { label: docLabel(col, d) } : {}),
        })),
      ] as const;
    }),
  );
  const collections = Object.fromEntries(entries) as FacilityGrnResetManifest['collections'];
  return facilityGrnResetManifestSchema.parse({
    facilityId,
    expectedCounts: {
      grns: collections.grns.length,
      inventorytransactions: collections.inventorytransactions.length,
      deliverychallans: collections.deliverychallans.length,
      internalmovements: collections.internalmovements.length,
      rentpayments: collections.rentpayments.length,
      rentextensions: collections.rentextensions.length,
    },
    collections,
  });
}

export interface VerifiedFacilityResetPlan {
  objectIdsByCollection: Record<FacilityResetCollection, unknown[]>;
  preservedCounts: Record<(typeof PRESERVED_COLLECTION_NAMES)[number], number>;
  countersSnapshot: RawDoc[];
  manifestSha256: string;
}

function assertManifestIntegrity(manifest: FacilityGrnResetManifest, facilityId: string): void {
  if (manifest.facilityId !== facilityId) {
    throw new Error(`MANIFEST_FACILITY_MISMATCH: expected '${facilityId}', got '${manifest.facilityId}'`);
  }
  for (const col of FACILITY_RESET_COLLECTIONS) {
    const entries = manifest.collections[col];
    const uniqueIds = new Set(entries.map((e) => e.id));
    if (uniqueIds.size !== entries.length) {
      throw new Error(`MANIFEST_DUPLICATE_IDS: duplicate IDs in manifest '${col}'`);
    }
    if (entries.length !== manifest.expectedCounts[col]) {
      throw new Error(
        `MANIFEST_COUNT_MISMATCH: '${col}' expectedCounts=${manifest.expectedCounts[col]} !== entries=${entries.length}`,
      );
    }
  }
}

function assertDependencyClosure(
  docsByCol: Record<FacilityResetCollection, RawDoc[]>,
  facilityId: string,
): void {
  const grnIds = new Set(docsByCol.grns.map((g) => String(g.id)));
  const challanIds = new Set(docsByCol.deliverychallans.map((c) => String(c.id)));
  const movementIds = new Set(docsByCol.internalmovements.map((m) => String(m.id)));
  const movementTxRefs = new Set<string>();
  for (const m of docsByCol.internalmovements) {
    const mId = String(m.id);
    movementTxRefs.add(mId);
    for (const gId of movementGrnIds(m)) movementTxRefs.add(`${mId}-${gId}`);
  }

  for (const g of docsByCol.grns) {
    if (String(g.facilityId) !== facilityId) throw new Error(`CROSS_FACILITY_DOC: grn '${String(g.id)}'`);
    if (g.mergedIntoGrnId && !grnIds.has(String(g.mergedIntoGrnId))) {
      throw new Error(`INCOMPLETE_CLOSURE: grn '${String(g.id)}' mergedIntoGrnId '${String(g.mergedIntoGrnId)}' outside set`);
    }
    if (g.groupId) throw new Error(`GROUP_DEPENDENCY_BLOCKED: grn '${String(g.id)}' belongs to group '${String(g.groupId)}'`);
  }
  const pairedSortingRefs = new Set(
    docsByCol.inventorytransactions
      .filter((t) => t.transactionType === 'INWARD_PUTAWAY' && String(t.referenceId).startsWith('mov-srt-'))
      .map((t) => `${String(t.grnId)}:${String(t.referenceId)}`),
  );
  for (const t of docsByCol.inventorytransactions) {
    if (!grnIds.has(String(t.grnId))) throw new Error(`INCOMPLETE_CLOSURE: tx '${String(t.id)}' grnId outside set`);
    const ref = String(t.referenceId);
    const isPairedSort = ref.startsWith('mov-srt-') && pairedSortingRefs.has(`${String(t.grnId)}:${ref}`);
    if (t.referenceType === 'DELIVERY' && !challanIds.has(ref) && !movementTxRefs.has(ref) && !isPairedSort) {
      throw new Error(`INCOMPLETE_CLOSURE: tx '${String(t.id)}' referenceId '${ref}' missing`);
    }
  }
  for (const c of docsByCol.deliverychallans) {
    if (!grnIds.has(String(c.grnId))) throw new Error(`INCOMPLETE_CLOSURE: challan '${String(c.id)}' grnId outside set`);
    if (c.movementId && !movementIds.has(String(c.movementId))) {
      throw new Error(`INCOMPLETE_CLOSURE: challan '${String(c.id)}' movementId '${String(c.movementId)}' missing`);
    }
  }
  for (const m of docsByCol.internalmovements) {
    if (movementGrnIds(m).some((id) => !grnIds.has(id))) {
      throw new Error(`INCOMPLETE_CLOSURE: movement '${String(m.id)}' references GRN outside set`);
    }
  }
  for (const p of docsByCol.rentpayments) {
    if (!grnIds.has(String(p.grnId))) throw new Error(`INCOMPLETE_CLOSURE: payment '${String(p.id)}' grnId outside set`);
    if (p.deliveryId && !challanIds.has(String(p.deliveryId))) {
      throw new Error(`INCOMPLETE_CLOSURE: payment '${String(p.id)}' deliveryId '${String(p.deliveryId)}' missing`);
    }
  }
  for (const e of docsByCol.rentextensions) {
    if (!grnIds.has(String(e.grnId))) throw new Error(`INCOMPLETE_CLOSURE: extension '${String(e.id)}' grnId outside set`);
  }
}

/** Verifies exact count, ID, fingerprint, cross-facility, and closure parity against the live DB. */
export async function verifyFacilityResetScope(
  db: DbHandle,
  facilityId: string,
  manifest: FacilityGrnResetManifest,
  session?: mongoose.ClientSession,
): Promise<VerifiedFacilityResetPlan> {
  assertManifestIntegrity(manifest, facilityId);
  const opt = session ? { session } : {};
  const facility = await db.collection('facilities').findOne({ id: facilityId }, opt);
  if (!facility) throw new Error(`FACILITY_NOT_FOUND: '${facilityId}' does not exist`);

  const docsEntries = await Promise.all(
    FACILITY_RESET_COLLECTIONS.map(async (col) => [col, await db.collection(col).find({ facilityId }, opt).toArray()] as const),
  );
  const docsByCol = Object.fromEntries(docsEntries) as unknown as Record<FacilityResetCollection, RawDoc[]>;
  const objectIdsByCollection = {} as Record<FacilityResetCollection, unknown[]>;

  for (const col of FACILITY_RESET_COLLECTIONS) {
    const liveDocs = docsByCol[col];
    const expected = manifest.collections[col];
    if (liveDocs.length !== expected.length) {
      throw new Error(`COUNT_DRIFT: '${col}' live=${liveDocs.length} !== manifest=${expected.length}`);
    }
    const liveById = new Map(liveDocs.map((d) => [String(d.id), d]));
    for (const entry of expected) {
      const doc = liveById.get(entry.id);
      if (!doc) throw new Error(`ID_DRIFT: '${col}' missing manifest id '${entry.id}'`);
      if (computeDocumentFingerprint(doc) !== entry.fingerprint) {
        throw new Error(`CONTENT_DRIFT: '${col}' document '${entry.id}' changed despite matching count/id`);
      }
    }
    objectIdsByCollection[col] = liveDocs.map((d) => d._id);
  }

  assertDependencyClosure(docsByCol, facilityId);
  const targetGrnIds = manifest.collections.grns.map((g) => g.id);
  const targetChIds = manifest.collections.deliverychallans.map((c) => c.id);
  const targetMovIds = manifest.collections.internalmovements.map((m) => m.id);
  const crossRefQueries: Array<[FacilityResetCollection, Record<string, unknown>]> = [
    ['inventorytransactions', { $or: [{ grnId: { $in: targetGrnIds } }, { referenceId: { $in: [...targetChIds, ...targetMovIds] } }] }],
    ['deliverychallans', { $or: [{ grnId: { $in: targetGrnIds } }, { movementId: { $in: targetMovIds } }] }],
    ['rentpayments', { $or: [{ grnId: { $in: targetGrnIds } }, { deliveryId: { $in: targetChIds } }] }],
    ['rentextensions', { grnId: { $in: targetGrnIds } }],
    ['internalmovements', { $or: [{ grnId: { $in: targetGrnIds } }, { targetGrnId: { $in: targetGrnIds } }, { sourceGrnIds: { $in: targetGrnIds } }] }],
    ['grns', { mergedIntoGrnId: { $in: targetGrnIds } }],
  ];
  const crossCounts = await Promise.all(
    crossRefQueries.map(([col, q]) => db.collection(col).countDocuments({ facilityId: { $ne: facilityId }, ...q }, opt)),
  );
  if (crossCounts.some((n) => n > 0)) {
    throw new Error('CROSS_FACILITY_REFERENCE: external facility documents reference manifest targets');
  }

  const [preservedEntries, countersSnapshot] = await Promise.all([
    Promise.all(PRESERVED_COLLECTION_NAMES.map(async (c) => [c, await db.collection(c).countDocuments({}, opt)] as const)),
    db.collection('counters').find({}, opt).sort({ facilityId: 1, counterType: 1, financialYear: 1 }).toArray(),
  ]);

  return {
    objectIdsByCollection,
    preservedCounts: Object.fromEntries(preservedEntries) as Record<(typeof PRESERVED_COLLECTION_NAMES)[number], number>,
    countersSnapshot,
    manifestSha256: createHash('sha256').update(JSON.stringify(sortJsonValue(manifest))).digest('hex'),
  };
}
