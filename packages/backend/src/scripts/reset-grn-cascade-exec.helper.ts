import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';
import {
  buildAffectedGrnCascadePlan,
  DEPENDENT_COLLECTION_NAMES,
  movementGrnIds,
  PRESERVED_COLLECTION_NAMES,
  type DbHandle,
  type PostCleanupIntegrityReport,
} from './reset-grn-cascade.helper.js';

/** Verifies zero orphaned references, zero remaining rate/4-bucket migration gaps, and untouched preserved data. */
export async function verifyPostCleanupIntegrity(
  db: DbHandle,
  preservedBefore: Record<(typeof PRESERVED_COLLECTION_NAMES)[number], number>,
  asOfDate = new Date(),
): Promise<PostCleanupIntegrityReport> {
  const remainingPlan = await buildAffectedGrnCascadePlan(db, { asOfDate });
  const [grns, txs, challans, movements, payments, extensions, preservedAfterEntries] = await Promise.all([
    db.collection('grns').find({}, { projection: { id: 1, mergedIntoGrnId: 1 } }).toArray(),
    db.collection('inventorytransactions').find({}, { projection: { grnId: 1, transactionType: 1, smallQuantity: 1, bigQuantity: 1, hybridQuantity: 1, unclassifiedQuantity: 1 } }).toArray(),
    db.collection('deliverychallans').find({}, { projection: { grnId: 1 } }).toArray(),
    db.collection('internalmovements').find({}, { projection: { targetGrnId: 1, sourceGrnIds: 1, grnId: 1 } }).toArray(),
    db.collection('rentpayments').find({}, { projection: { grnId: 1 } }).toArray(),
    db.collection('rentextensions').find({}, { projection: { grnId: 1 } }).toArray(),
    Promise.all(PRESERVED_COLLECTION_NAMES.map(async (c) => [c, await db.collection(c).countDocuments({})] as const)),
  ]);
  const grnIds = new Set(grns.map((g) => String(g.id)));
  const balances = new Map<string, number>();
  for (const t of txs) {
    const qty = Number(t.smallQuantity ?? 0) + Number(t.bigQuantity ?? 0) + Number(t.hybridQuantity ?? 0) + Number(t.unclassifiedQuantity ?? 0);
    balances.set(String(t.grnId), (balances.get(String(t.grnId)) ?? 0) + (t.transactionType === 'INWARD_PUTAWAY' ? qty : -qty));
  }
  const preservedAfter = Object.fromEntries(preservedAfterEntries);
  return {
    remainingGrns: grns.length,
    orphanRefs: {
      txWithoutGrn: txs.filter((t) => !grnIds.has(String(t.grnId))).length,
      challanWithoutGrn: challans.filter((c) => !grnIds.has(String(c.grnId))).length,
      paymentWithoutGrn: payments.filter((p) => !grnIds.has(String(p.grnId))).length,
      extensionWithoutGrn: extensions.filter((e) => !grnIds.has(String(e.grnId))).length,
      movementWithMissingGrn: movements.filter((m) => movementGrnIds(m).some((id) => !grnIds.has(id))).length,
      danglingMergedInto: grns.filter((g) => g.mergedIntoGrnId && !grnIds.has(String(g.mergedIntoGrnId))).length,
    },
    remainingRateGaps: remainingPlan.targetGrns.filter((g) => g.reasons.some((r) => r.startsWith('missing-') || r.startsWith('Missing '))).length,
    remainingLegacyLedgerGrns: remainingPlan.targetGrns.filter((g) => g.reasons.includes('legacy-unmigrated-4bucket-ledger')).length,
    negativeBalanceGrns: [...balances.entries()].filter(([, bal]) => bal < 0).map(([id]) => id),
    preservedMatches: PRESERVED_COLLECTION_NAMES.every((k) => preservedAfter[k] === preservedBefore[k]),
  };
}

/** Validates confirmation guards, runs atomic cascade deletion by exact _id sets, and verifies integrity. */
export async function executeAffectedGrnCascadePlan(
  db: DbHandle,
  confirmedIds: string[],
  options: { backupId?: string; requireBackup?: boolean; asOfDate?: Date } = {},
): Promise<{ deletedCounts: Record<string, number>; integrity: PostCleanupIntegrityReport }> {
  if (confirmedIds.length === 0) throw new Error('Refusing to delete: --confirm-grn-id is required.');
  const plan = await buildAffectedGrnCascadePlan(db, { seedGrnIds: confirmedIds, asOfDate: options.asOfDate });
  const closureIds = new Set(plan.targetGrns.map((g) => g.id));
  const confirmedSet = new Set(confirmedIds);
  const missingLinked = [...closureIds].filter((id) => !confirmedSet.has(id));
  if (missingLinked.length > 0) {
    throw new Error(`Refusing partial delete; missing linked connected-graph GRN id(s): ${missingLinked.join(', ')}`);
  }
  const unknownOrHealthy = plan.targetGrns.filter((g) => g.reasons.length === 1 && g.reasons[0] === 'explicit-seed');
  if (unknownOrHealthy.length > 0) {
    throw new Error(`Refusing delete of non-affected GRN id(s): ${unknownOrHealthy.map((g) => g.id).join(', ')}`);
  }
  if (confirmedIds.some((id) => !closureIds.has(id))) {
    const missing = confirmedIds.filter((id) => !closureIds.has(id));
    throw new Error(`Refusing delete; GRN id(s) not found: ${missing.join(', ')}`);
  }
  if (plan.externalDanglingRefs.length > 0) {
    throw new Error(`Aborting; external references would be left dangling: ${plan.externalDanglingRefs.join(', ')}`);
  }
  if (options.requireBackup || options.backupId) {
    if (!options.backupId) throw new Error('Refusing live cascade delete without --backup-id=<verified_backup_id>.');
    const bDoc = await db.collection('backuplogs').findOne({ id: options.backupId, status: 'COMPLETED' });
    if (!bDoc || !bDoc.checksum) throw new Error(`Verified COMPLETED backup '${options.backupId}' with checksum not found in backuplogs.`);
  }

  const deletedCounts: Record<string, number> = {};
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      for (const col of DEPENDENT_COLLECTION_NAMES) {
        const ids = plan.targets[col].objectIds;
        if (ids.length === 0) { deletedCounts[col] = 0; continue; }
        const res = await db.collection(col).deleteMany({ _id: { $in: ids as never[] } }, { session });
        deletedCounts[col] = res.deletedCount;
      }
    });
  } finally {
    await session.endSession();
  }

  const integrity = await verifyPostCleanupIntegrity(db, plan.preservedCounts, options.asOfDate);
  return { deletedCounts, integrity };
}

/** Runs cascade dry-run preview or guarded live execution from CLI arguments. */
export async function runCascadeCleanupCli(
  db: DbHandle,
  opts: { apply: boolean; isLiveDb: boolean; confirmedIds: string[]; backupId?: string; asOfDate: Date },
): Promise<void> {
  const plan = await buildAffectedGrnCascadePlan(db, {
    seedGrnIds: opts.confirmedIds.length > 0 ? opts.confirmedIds : undefined,
    asOfDate: opts.asOfDate,
  });

  logger.info('\n--- Cascade Cleanup Pre-flight ---');
  logger.info(`affected connected GRNs : ${plan.targetGrns.length}`);
  for (const g of plan.targetGrns) {
    const l = g.linkedCounts;
    logger.info(
      `  - ${g.grnNumber} (${g.id}, date ${g.date}, ${g.status}, ${g.bagType}, ${g.bags} bags, customer=${g.customerName}): ` +
        `tx=${l.txs} ch=${l.challans} pay=${l.payments} ext=${l.extensions} mov=${l.movements} | reasons=[${g.reasons.join('; ')}]`,
    );
  }
  logger.info('dependent deletion targets (exact IDs):');
  for (const [col, target] of Object.entries(plan.targets)) {
    logger.info(`  - ${col}: ${target.ids.length} [${target.labels.slice(0, 10).join(', ')}${target.labels.length > 10 ? ', ...' : ''}]`);
  }
  logger.info(`external dangling refs  : ${plan.externalDanglingRefs.length}`);
  logger.info(`latest verified backup  : ${plan.latestBackup ? `${plan.latestBackup.id} (checksum=${plan.latestBackup.checksum})` : 'NONE'}`);
  for (const name of PRESERVED_COLLECTION_NAMES) {
    logger.info(`  preserved ${name.padEnd(16)}: ${plan.preservedCounts[name]}`);
  }

  if (!opts.apply) {
    logger.info('\nDry run complete. Re-run with --cascade-grns --apply --confirm-grn-id=<ids> --backup-id=<id> to execute.');
    return;
  }
  const { deletedCounts, integrity } = await executeAffectedGrnCascadePlan(db, opts.confirmedIds, {
    backupId: opts.backupId, requireBackup: opts.isLiveDb, asOfDate: opts.asOfDate,
  });
  logger.info('\n--- Cascade Post-verify ---');
  logger.info(`deletedCounts=${JSON.stringify(deletedCounts)}`);
  logger.info(`integrity=${JSON.stringify(integrity)}`);
  if (Object.values(integrity.orphanRefs).some((n) => n > 0) || integrity.negativeBalanceGrns.length > 0 || !integrity.preservedMatches) {
    throw new Error('Post-cleanup integrity verification failed!');
  }
  logger.info('\nCascade cleanup complete.');
}
