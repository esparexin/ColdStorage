/**
 * Guarded facility-scoped testing GRN reset CLI (Scope A rehearsal / pre-go-live).
 * Defaults to DRY RUN; rejects live production (`cold_storage`) and Atlas targets unless `--allow-live` is passed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type mongoose from 'mongoose';
import {
  assertSafeDatabaseTarget, connectToDatabase, disconnectDatabase, isAtlasUri, isLiveDatabaseName,
} from '../database/connection.js';
import { findMissingGrnUniqueIndexes, inspectDatabaseIndexesReadOnly } from '../database/indexes.js';
import { auditService } from '../modules/audit/audit.service.js';
import { decryptBackupArchive, getValidEncryptionKey } from '../modules/backup/backup-crypto.js';
import { readBackupArchive } from '../modules/backup/backup-restore.service.js';
import { runInTransaction } from '../modules/common/mongo-retry.helper.js';
import { logger } from '../utils/logger.js';
import {
  buildFacilityGrnManifest, FACILITY_RESET_COLLECTIONS, facilityGrnResetManifestSchema,
  verifyFacilityResetScope, type FacilityGrnResetManifest, type VerifiedFacilityResetPlan,
} from './reset-facility-grns.helper.js';
import { movementGrnIds, PRESERVED_COLLECTION_NAMES, type DbHandle } from './reset-grn-cascade.helper.js';

export interface FacilityResetOptions {
  facilityId: string;
  backupId: string;
  manifest: FacilityGrnResetManifest;
  apply: boolean;
  allowLive?: boolean;
  targetUri: string;
  overrideBackupKey?: string;
  afterDeleteHook?: (session: mongoose.ClientSession) => Promise<void>;
}

export interface FacilityResetResult {
  mode: 'DRY_RUN' | 'APPLIED';
  database: string;
  facilityId: string;
  backupId: string;
  manifestSha256: string;
  deletedCounts: Record<string, number>;
  preservedCounts: Record<string, number>;
  remainingFacilityCounts: Record<string, number>;
  missingGrnUniqueIndexes: string[];
}

function argSingle(flag: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`${flag}=`));
  return hit ? hit.slice(flag.length + 1).trim() || undefined : undefined;
}

/** Validates backup completion, checksum, decryptability, and exact manifest ID coverage. */
export async function verifyBackupCoversManifest(
  backupId: string,
  manifest: FacilityGrnResetManifest,
  overrideKey?: string,
): Promise<void> {
  if (!backupId) throw new Error('BACKUP_REQUIRED: --backup-id is required');
  const { buffer, checksumMatch } = await readBackupArchive(backupId);
  if (!checksumMatch) throw new Error(`BACKUP_CHECKSUM_INVALID: '${backupId}' failed checksum`);
  const payload = decryptBackupArchive(buffer, getValidEncryptionKey(overrideKey).toString('hex')) as {
    metadata?: { format?: string };
    entities?: Record<string, Array<{ id?: unknown; facilityId?: unknown }>>;
  };
  if (payload.metadata?.format !== 'COLD_STORAGE_BACKUP') throw new Error('ARCHIVE_CORRUPTED: unexpected backup format');
  const entities = payload.entities ?? {};
  const map: Array<[keyof FacilityGrnResetManifest['collections'], string]> = [
    ['grns', 'grns'], ['inventorytransactions', 'inventoryTransactions'],
    ['deliverychallans', 'deliveryChallans'], ['internalmovements', 'internalMovements'],
    ['rentpayments', 'rentPayments'], ['rentextensions', 'rentExtensions'],
  ];
  for (const [mKey, bKey] of map) {
    const docs = Array.isArray(entities[bKey]) ? entities[bKey] : [];
    const idsInBackup = new Set(docs.filter((d) => String(d.facilityId ?? '') === manifest.facilityId).map((d) => String(d.id ?? '')));
    if (docs.length < manifest.expectedCounts[mKey]) {
      throw new Error(`BACKUP_SCOPE_INCOMPLETE: '${bKey}' backedUp=${docs.length} < manifest=${manifest.expectedCounts[mKey]}`);
    }
    for (const entry of manifest.collections[mKey]) {
      if (!idsInBackup.has(entry.id)) {
        throw new Error(`BACKUP_MISSING_MANIFEST_ID: '${bKey}' missing '${entry.id}' for facility '${manifest.facilityId}'`);
      }
    }
  }
}

async function verifyPostResetInvariants(
  db: DbHandle,
  facilityId: string,
  prePlan: VerifiedFacilityResetPlan,
  session: mongoose.ClientSession,
): Promise<Record<string, number>> {
  const remainingFacilityCounts: Record<string, number> = {};
  for (const col of FACILITY_RESET_COLLECTIONS) {
    remainingFacilityCounts[col] = await db.collection(col).countDocuments({ facilityId }, { session });
    if (remainingFacilityCounts[col] !== 0) {
      throw new Error(`POST_RESET_INVARIANT_FAILED: '${col}' still has ${remainingFacilityCounts[col]} doc(s)`);
    }
  }
  const [grns, txs, challans, movements, payments, extensions, preservedEntries, countersNow] = await Promise.all([
    db.collection('grns').find({}, { projection: { id: 1, mergedIntoGrnId: 1 }, session }).toArray(),
    db.collection('inventorytransactions').find({}, { projection: { grnId: 1, transactionType: 1, smallQuantity: 1, bigQuantity: 1, hybridQuantity: 1, unclassifiedQuantity: 1 }, session }).toArray(),
    db.collection('deliverychallans').find({}, { projection: { id: 1, grnId: 1 }, session }).toArray(),
    db.collection('internalmovements').find({}, { projection: { targetGrnId: 1, sourceGrnIds: 1, grnId: 1 }, session }).toArray(),
    db.collection('rentpayments').find({}, { projection: { grnId: 1, deliveryId: 1 }, session }).toArray(),
    db.collection('rentextensions').find({}, { projection: { grnId: 1 }, session }).toArray(),
    Promise.all(PRESERVED_COLLECTION_NAMES.map(async (c) => [c, await db.collection(c).countDocuments({}, { session })] as const)),
    db.collection('counters').find({}, { session }).sort({ facilityId: 1, counterType: 1, financialYear: 1 }).toArray(),
  ]);
  const grnIds = new Set(grns.map((g) => String(g.id)));
  const chIds = new Set(challans.map((c) => String(c.id ?? '')));
  const balances = new Map<string, number>();
  for (const t of txs) {
    const qty = Number(t.smallQuantity ?? 0) + Number(t.bigQuantity ?? 0) + Number(t.hybridQuantity ?? 0) + Number(t.unclassifiedQuantity ?? 0);
    balances.set(String(t.grnId), (balances.get(String(t.grnId)) ?? 0) + (t.transactionType === 'INWARD_PUTAWAY' ? qty : -qty));
  }
  const orphans =
    txs.filter((t) => !grnIds.has(String(t.grnId))).length +
    challans.filter((c) => !grnIds.has(String(c.grnId))).length +
    payments.filter((p) => !grnIds.has(String(p.grnId)) || (p.deliveryId && !chIds.has(String(p.deliveryId)))).length +
    extensions.filter((e) => !grnIds.has(String(e.grnId))).length +
    movements.filter((m) => movementGrnIds(m).some((id) => !grnIds.has(id))).length +
    grns.filter((g) => g.mergedIntoGrnId && !grnIds.has(String(g.mergedIntoGrnId))).length;
  if (orphans > 0) throw new Error(`POST_RESET_ORPHANS_DETECTED: ${orphans}`);
  if ([...balances.values()].some((v) => v < 0)) throw new Error('POST_RESET_NEGATIVE_BALANCE');

  const preservedAfter = Object.fromEntries(preservedEntries);
  if (!PRESERVED_COLLECTION_NAMES.every((k) => preservedAfter[k] === prePlan.preservedCounts[k])) {
    throw new Error('POST_RESET_PRESERVED_MISMATCH');
  }
  if (JSON.stringify(countersNow) !== JSON.stringify(prePlan.countersSnapshot)) {
    throw new Error('POST_RESET_COUNTER_MUTATION');
  }
  return remainingFacilityCounts;
}

/** Validates guards and runs dry-run or atomic facility GRN reset inside a replica-set transaction. */
export async function executeFacilityGrnReset(
  conn: mongoose.Connection,
  opts: FacilityResetOptions,
): Promise<FacilityResetResult> {
  const db = conn.db as unknown as DbHandle;
  if (!db) throw new Error('Database handle unavailable');
  assertSafeDatabaseTarget(opts.targetUri);
  if (opts.apply && !opts.allowLive && (isLiveDatabaseName(db.databaseName) || isAtlasUri(opts.targetUri))) {
    throw new Error('PRODUCTION_EXECUTION_DISABLED: Live/Atlas reset requires --allow-live authorization');
  }

  await verifyBackupCoversManifest(opts.backupId, opts.manifest, opts.overrideBackupKey);
  const preflight = await verifyFacilityResetScope(db, opts.facilityId, opts.manifest);
  const idxBefore = await inspectDatabaseIndexesReadOnly(conn);

  if (!opts.apply) {
    return {
      mode: 'DRY_RUN', database: db.databaseName, facilityId: opts.facilityId, backupId: opts.backupId,
      manifestSha256: preflight.manifestSha256,
      deletedCounts: Object.fromEntries(FACILITY_RESET_COLLECTIONS.map((c) => [c, 0])),
      preservedCounts: preflight.preservedCounts,
      remainingFacilityCounts: opts.manifest.expectedCounts,
      missingGrnUniqueIndexes: findMissingGrnUniqueIndexes(idxBefore.GRN),
    };
  }

  const deletedCounts: Record<string, number> = {};
  let remainingFacilityCounts: Record<string, number> = {};
  await runInTransaction(async (session) => {
    const plan = await verifyFacilityResetScope(db, opts.facilityId, opts.manifest, session);
    for (const col of FACILITY_RESET_COLLECTIONS) {
      const ids = plan.objectIdsByCollection[col];
      if (ids.length === 0) { deletedCounts[col] = 0; continue; }
      const res = await db.collection(col).deleteMany({ _id: { $in: ids as never[] }, facilityId: opts.facilityId }, { session });
      if (res.deletedCount !== ids.length) {
        throw new Error(`DELETE_COUNT_MISMATCH: '${col}' deleted=${res.deletedCount} !== expected=${ids.length}`);
      }
      deletedCounts[col] = res.deletedCount;
    }
    if (opts.afterDeleteHook) await opts.afterDeleteHook(session);
    remainingFacilityCounts = await verifyPostResetInvariants(db, opts.facilityId, plan, session);
  });

  const idxAfter = await inspectDatabaseIndexesReadOnly(conn);
  if (JSON.stringify(idxBefore) !== JSON.stringify(idxAfter)) {
    throw new Error('INDEX_DRIFT_DETECTED');
  }
  await auditService.log({
    eventType: 'GRN_DELETED', severity: 'WARN', facilityId: opts.facilityId, resource: 'grn', resourceId: null,
    details: { action: 'SCOPE_A_FACILITY_GRN_RESET', backupId: opts.backupId, manifestSha256: preflight.manifestSha256, deletedCounts },
  });
  return {
    mode: 'APPLIED', database: db.databaseName, facilityId: opts.facilityId, backupId: opts.backupId,
    manifestSha256: preflight.manifestSha256, deletedCounts,
    preservedCounts: preflight.preservedCounts, remainingFacilityCounts,
    missingGrnUniqueIndexes: findMissingGrnUniqueIndexes(idxAfter.GRN),
  };
}

async function runCli(): Promise<void> {
  const facilityId = argSingle('--facility-id') ?? '';
  const backupId = argSingle('--backup-id') ?? '';
  const manifestPath = argSingle('--manifest');
  const exportPath = argSingle('--export-manifest');
  const apply = process.argv.includes('--apply');
  const allowLive = process.argv.includes('--allow-live');
  const uri = process.env.MONGODB_TEST_URI || process.env.MONGODB_URI || '';
  if (!uri) throw new Error('MONGODB_TEST_URI or MONGODB_URI is required');
  if (!facilityId) throw new Error('--facility-id is required');
  assertSafeDatabaseTarget(uri);

  await connectToDatabase(uri);
  try {
    const mongooseMod = (await import('mongoose')).default;
    if (exportPath) {
      if (apply) throw new Error('Cannot combine --export-manifest with --apply');
      const m = await buildFacilityGrnManifest(mongooseMod.connection.db as unknown as DbHandle, facilityId);
      fs.writeFileSync(path.resolve(exportPath), JSON.stringify(m, null, 2));
      logger.info('facility_manifest_exported', { facilityId, exportPath, expectedCounts: m.expectedCounts });
      return;
    }
    if (!manifestPath) throw new Error('--manifest is required');
    const manifest = facilityGrnResetManifestSchema.parse(JSON.parse(fs.readFileSync(path.resolve(manifestPath), 'utf8')));
    const result = await executeFacilityGrnReset(mongooseMod.connection, {
      facilityId, backupId, manifest, apply, allowLive, targetUri: uri,
    });
    logger.info('facility_grn_reset_result', { ...result });
  } finally {
    await disconnectDatabase();
  }
}

const isEntrypoint = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isEntrypoint) {
  runCli().catch((err: unknown) => {
    logger.error('facility_grn_reset_failed', { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  });
}
