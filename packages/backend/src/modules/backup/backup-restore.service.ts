import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { backupInspectResponseSchema, type BackupInspectResponse } from '@cold-storage/contracts';
import { config } from '../../config.js';
import { assertSafeDatabaseTarget } from '../../database/connection.js';
import { BackupLogModel } from '../../database/models/backup-log.model.js';
import { auditService } from '../audit/audit.service.js';
import { runInTransaction } from '../common/mongo-retry.helper.js';
import { toEqId } from '../../utils/query-sanitizer.js';
import { decryptBackupArchive, getValidEncryptionKey } from './backup-crypto.js';
import { COMPOUND_IDENTITY_FIELDS, RESTORE_TARGETS, type RestorableSchema } from './backup-restore-targets.js';

const EXPECTED_FORMAT = 'COLD_STORAGE_BACKUP';

/**
 * Recursively hydrates ISO date strings back into Date objects across top-level,
 * subdocument, and DocumentArray paths, while stripping undefined keys.
 */
export function hydrateBypassedSchemaDates(
  schema: RestorableSchema,
  doc: Record<string, unknown>,
): Record<string, unknown> {
  const hydrated: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) {
    if (v !== undefined) hydrated[k] = v;
  }
  schema.eachPath((pathname, schemaType) => {
    const val = hydrated[pathname];
    if (val === undefined) return;
    if (schemaType.instance === 'Date' && typeof val === 'string') {
      const parsed = new Date(val);
      if (!Number.isNaN(parsed.getTime())) hydrated[pathname] = parsed;
      return;
    }
    if (schemaType.schema) {
      if (Array.isArray(val)) {
        hydrated[pathname] = val.map((item) =>
          item && typeof item === 'object'
            ? hydrateBypassedSchemaDates(schemaType.schema!, item as Record<string, unknown>)
            : item,
        );
      } else if (val && typeof val === 'object') {
        hydrated[pathname] = hydrateBypassedSchemaDates(
          schemaType.schema,
          val as Record<string, unknown>,
        );
      }
    }
  });
  return hydrated;
}

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export async function readBackupArchive(
  backupId: string,
): Promise<{ logId: string; buffer: Buffer; checksumMatch: boolean }> {
  const log = await BackupLogModel.findOne({ id: toEqId(backupId) }).lean().exec();
  if (!log || log.status !== 'COMPLETED') {
    throw new Error('BACKUP_NOT_FOUND: completed backup with this id does not exist');
  }
  const buffer = await fs.readFile(log.storageLocation);
  const checksumMatch = Boolean(log.checksum && sha256Hex(buffer) === log.checksum);
  if (log.checksum && !checksumMatch) {
    throw new Error('ARCHIVE_CORRUPTED: checksum mismatch, refuse to serve');
  }
  return { logId: log.id, buffer, checksumMatch };
}

export async function inspectBackup(
  backupId: string,
  overrideKey?: string,
): Promise<BackupInspectResponse> {
  const { buffer, checksumMatch } = await readBackupArchive(backupId);
  const keyBuffer = getValidEncryptionKey(overrideKey);
  const payload = decryptBackupArchive(buffer, keyBuffer.toString('hex')) as {
    metadata?: { format?: string; version?: string; createdAt?: string };
    entities?: Record<string, unknown[]>;
  };
  if (payload.metadata?.format !== EXPECTED_FORMAT) {
    throw new Error('ARCHIVE_CORRUPTED: unexpected backup format');
  }
  const entities = payload.entities ?? {};
  const entityCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(entities)) {
    entityCounts[k] = Array.isArray(v) ? v.length : 0;
  }
  return backupInspectResponseSchema.parse({
    id: backupId,
    format: payload.metadata?.format ?? 'unknown',
    version: payload.metadata?.version ?? 'unknown',
    createdAt: payload.metadata?.createdAt ?? new Date(0).toISOString(),
    checksumMatch,
    entityCounts,
  });
}

export interface RestoreResult {
  backupId: string;
  dryRun: boolean;
  targetDatabase: string;
  entityCounts: Record<string, number>;
  upsertedCounts?: Record<string, number>;
}

/**
 * Full restore with safeguards (BKP-03).
 * - `confirm` must equal backupId (proves inspection).
 * - `assertSafeDatabaseTarget` always enforced; live cold_storage writes
 *   additionally require BACKUP_ALLOW_LIVE_RESTORE=true.
 * - Take a fresh backup before any non-dry-run restore (documented in runbook).
 * - Upsert by `id`, never drop collections.
 */
export async function restoreBackup(
  userId: string,
  input: { backupId: string; confirm: string; dryRun?: boolean; targetDatabase?: string },
  overrideKey?: string,
): Promise<RestoreResult> {
  const { backupId, confirm, dryRun = true, targetDatabase } = input;
  if (confirm !== backupId) {
    throw new Error('RESTORE_CONFIRM_MISMATCH: confirm must equal backupId');
  }
  const { buffer } = await readBackupArchive(backupId);
  const keyBuffer = getValidEncryptionKey(overrideKey);
  const payload = decryptBackupArchive(buffer, keyBuffer.toString('hex')) as {
    metadata?: { format?: string };
    entities?: Record<string, Array<Record<string, unknown>>>;
  };
  if (payload.metadata?.format !== EXPECTED_FORMAT) {
    throw new Error('ARCHIVE_CORRUPTED: unexpected backup format');
  }
  const currentDb = mongoose.connection.name || 'unknown';
  const targetDb = targetDatabase ?? currentDb;
  const mongoUri = config.mongoUri ?? '';
  assertSafeDatabaseTarget(mongoUri);
  if (targetDb === 'cold_storage' && !dryRun && config.backupAllowLiveRestore !== true) {
    throw new Error('RESTORE_LIVE_BLOCKED: set BACKUP_ALLOW_LIVE_RESTORE=true to write live DB');
  }
  if (targetDb !== currentDb && !dryRun) {
    throw new Error('RESTORE_TARGET_MISMATCH: non-dry-run restores must target the active DB');
  }
  const entities = payload.entities ?? {};
  const entityCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(entities)) {
    entityCounts[k] = Array.isArray(v) ? v.length : 0;
  }
  if (dryRun) {
    await auditService.log({
      eventType: 'BACKUP_TRIGGERED',
      severity: 'INFO',
      userId,
      resource: 'backup',
      resourceId: backupId,
      details: { restoreDryRun: true, entityCounts },
    });
    return { backupId, dryRun: true, targetDatabase: targetDb, entityCounts };
  }
  // The restore writes to up to 16 collections atomically via batched bulkWrite
  // inside one transaction; native-driver bulkWrite bypasses immutability hooks.
  const restoreBatchSize = config.backupRestoreBatchSize;
  const upsertedCounts = await runInTransaction<Record<string, number>>(async (session) => {
    const counts: Record<string, number> = {};
    for (const target of RESTORE_TARGETS) {
      const docs = entities[target.key];
      if (!Array.isArray(docs) || docs.length === 0) {
        counts[target.key] = 0;
        continue;
      }
      const { modelRef, identity, key } = target;
      const bulkOps: Array<Record<string, unknown>> = [];
      for (const doc of docs as Array<Record<string, unknown>>) {
        const { _id, __v, ...rest } = doc;
        void _id;
        void __v;

        let filter: Record<string, unknown>;
        if (identity === 'compound') {
          filter = Object.fromEntries(COMPOUND_IDENTITY_FIELDS.map((f) => [f, doc[f] as unknown]));
          if (COMPOUND_IDENTITY_FIELDS.some((f) => doc[f] === undefined)) continue;
        } else {
          const docId = doc[identity];
          if (typeof docId !== 'string' || !docId) continue;
          filter = { [identity]: docId };
        }

        const hydrated = hydrateBypassedSchemaDates(modelRef.schema, rest);
        if (!target.bypassImmutabilityGuard && typeof modelRef.hydrate === 'function') {
          const validationErr = modelRef.hydrate(hydrated).validateSync();
          if (validationErr) throw validationErr;
        }
        bulkOps.push({
          updateOne: { filter, update: { $set: hydrated }, upsert: true },
        });
      }

      if (target.bypassImmutabilityGuard) {
        const collName = (modelRef as unknown as { collection: { collectionName: string } })
          .collection.collectionName;
        const coll = mongoose.connection.collection(collName);
        for (let i = 0; i < bulkOps.length; i += restoreBatchSize) {
          await coll.bulkWrite(bulkOps.slice(i, i + restoreBatchSize) as never, {
            ordered: true,
            session,
          } as never);
        }
      } else {
        for (let i = 0; i < bulkOps.length; i += restoreBatchSize) {
          await modelRef.bulkWrite(bulkOps.slice(i, i + restoreBatchSize), {
            ordered: true,
            session,
          });
        }
      }
      counts[key] = bulkOps.length;
    }
    return counts;
  });
  await auditService.log({
    eventType: 'BACKUP_TRIGGERED',
    severity: 'CRITICAL',
    userId,
    resource: 'backup',
    resourceId: backupId,
    details: { restoreDryRun: false, targetDatabase: targetDb, upsertedCounts },
  });
  return { backupId, dryRun: false, targetDatabase: targetDb, entityCounts, upsertedCounts };
}
