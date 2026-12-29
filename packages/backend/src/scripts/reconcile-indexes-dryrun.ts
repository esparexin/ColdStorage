/**
 * Read-only / dry-run MongoDB index reconciliation utility.
 * Inspects declared Mongoose schema indexes vs. live MongoDB collections & indexes.
 * Strictly NEVER executes createIndex, dropIndex, syncIndexes, or collection drops.
 *
 * Usage:
 *   MONGODB_URI="mongodb://127.0.0.1:27017/cold_storage_test" npx jiti packages/backend/src/scripts/reconcile-indexes-dryrun.ts
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { assertSafeDatabaseTarget, connectToDatabase, disconnectDatabase } from '../database/connection.js';
import {
  findRedundantDeclaredIndexes,
  inspectDatabaseIndexesReadOnly,
  verifyIndexDeclarations,
} from '../database/indexes.js';
import { logger } from '../utils/logger.js';

export interface IndexOpManifestEntry {
  action: 'ADD_DECLARED_INDEX' | 'REVIEW_DROP_EXTRA_INDEX' | 'REVIEW_DROP_EMPTY_LEGACY_COLLECTION';
  collection: string;
  target: string;
  key?: Record<string, unknown>;
  rollbackNote: string;
}

function keySig(key: Record<string, unknown>): string {
  return JSON.stringify(Object.entries(key));
}

export async function buildDryRunIndexManifest(conn: mongoose.Connection) {
  const db = conn.db;
  if (!db) throw new Error('Database handle unavailable');

  const [declaredReports, liveByModel, rawCollections, redundantDeclared] = await Promise.all([
    Promise.resolve(verifyIndexDeclarations()),
    inspectDatabaseIndexesReadOnly(conn),
    db.listCollections().toArray(),
    Promise.resolve(findRedundantDeclaredIndexes()),
  ]);

  const manifest: IndexOpManifestEntry[] = [];
  const activeCollectionNames = new Set<string>();

  for (const report of declaredReports) {
    const model = Object.values(mongoose.models).find(
      (m) => m.modelName.toLowerCase() === report.modelName.toLowerCase(),
    );
    if (model) activeCollectionNames.add(model.collection.name);

    const expectedKeys = new Map<string, Record<string, unknown>>();
    expectedKeys.set(keySig({ _id: 1 }), { _id: 1 });
    for (const f of report.singleFieldIndexes) expectedKeys.set(keySig({ [f]: 1 }), { [f]: 1 });
    for (const c of report.compoundIndexes) expectedKeys.set(keySig(c), c);

    const liveIndexes = liveByModel[report.modelName] ?? [];
    const liveKeys = new Set(liveIndexes.map((i) => keySig(i.key)));

    for (const [sig, key] of expectedKeys) {
      if (!liveKeys.has(sig)) {
        const coll = model?.collection.name ?? report.modelName;
        manifest.push({
          action: 'ADD_DECLARED_INDEX',
          collection: coll,
          target: JSON.stringify(key),
          key,
          rollbackNote: `db.getCollection('${coll}').dropIndex('${Object.entries(key).map(([k, v]) => `${k}_${String(v)}`).join('_')}')`,
        });
      }
    }

    for (const idx of liveIndexes) {
      const sig = keySig(idx.key);
      if (!expectedKeys.has(sig) && idx.name !== '_id_') {
        const coll = model?.collection.name ?? report.modelName;
        manifest.push({
          action: 'REVIEW_DROP_EXTRA_INDEX',
          collection: coll,
          target: idx.name,
          key: idx.key,
          rollbackNote: `db.getCollection('${coll}').createIndex(${JSON.stringify(idx.key)}, { name: '${idx.name}' })`,
        });
      }
    }
  }

  for (const col of rawCollections) {
    if (col.name.startsWith('system.') || activeCollectionNames.has(col.name)) continue;
    if ((await db.collection(col.name).countDocuments()) === 0) {
      manifest.push({
        action: 'REVIEW_DROP_EMPTY_LEGACY_COLLECTION',
        collection: col.name,
        target: col.name,
        rollbackNote: `Recreate empty collection '${col.name}' if legacy reader references it`,
      });
    }
  }

  return {
    mode: 'DRY_RUN_READ_ONLY' as const,
    database: db.databaseName,
    declaredModels: declaredReports.length,
    redundantDeclared,
    operationCount: manifest.length,
    manifest,
  };
}

async function runCli(): Promise<void> {
  const uri = process.env.MONGODB_URI || process.env.MONGODB_TEST_URI;
  if (!uri) throw new Error('MONGODB_URI or MONGODB_TEST_URI is required');

  assertSafeDatabaseTarget(uri);
  await connectToDatabase(uri);
  try {
    const report = await buildDryRunIndexManifest(mongoose.connection);
    logger.info('index_reconciliation_dry_run', report);
  } finally {
    await disconnectDatabase();
  }
}

const isEntrypoint = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isEntrypoint) {
  runCli().catch((err: unknown) => {
    logger.error('index_reconciliation_dry_run_failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}
