/**
 * Idempotent chronological migration for the 4-bucket InventoryTransaction model (EX-14).
 *
 * Defaults to DRY RUN (`--apply` required for writes, `--allow-live` required for `cold_storage`).
 * Supports `--backup-file <path>` before writing and `--rollback <path>` to restore exact buckets.
 * Never modifies bills, cash memos, payments, challans, rent extensions, or ambiguous GRNs.
 */
import fs from 'node:fs';
import mongoose from 'mongoose';
import { isHybridBagCategory, resolveStoredCompositionVerified, sumLedgerBuckets } from '@cold-storage/contracts';
import { assertSafeDatabaseTarget, connectToDatabase } from '../database/connection.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { InventoryTransactionModel, type InventoryTransactionDoc } from '../database/models/inventory-transaction.model.js';
import { logger } from '../utils/logger.js';

interface BucketUpdate { id: string; smallQuantity: number; bigQuantity: number; hybridQuantity: number; unclassifiedQuantity: number; }
interface BackupEntry { id: string; smallQuantity: number; bigQuantity: number; hybridQuantity: number; unclassifiedQuantity: number; }

function argValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : undefined;
}

export async function runChronologicalClassification(): Promise<{
  updates: BucketUpdate[]; backups: BackupEntry[]; skipped: number; ambiguous: Array<{ grnId: string; reason: string }>;
}> {
  const [grns, txs, movs, challans] = await Promise.all([
    GrnModel.find().lean().exec(),
    InventoryTransactionModel.find().sort({ createdAt: 1, _id: 1 }).lean<InventoryTransactionDoc[]>().exec(),
    InternalMovementModel.find().sort({ movementDate: 1 }).lean().exec(),
    DeliveryChallanModel.find().lean().exec(),
  ]);
  const movById = new Map(movs.map((m) => [m.id, m]));
  const challanById = new Map(challans.map((c) => [c.id, c]));
  const txByGrn = new Map<string, InventoryTransactionDoc[]>();
  for (const t of txs) {
    const list = txByGrn.get(t.grnId);
    if (list) list.push(t); else txByGrn.set(t.grnId, [t]);
  }

  const updates: BucketUpdate[] = [];
  const backups: BackupEntry[] = [];
  const ambiguous: Array<{ grnId: string; reason: string }> = [];
  let skipped = 0;

  for (const grn of grns) {
    const list = txByGrn.get(grn.id) ?? [];
    if (!list.length) { skipped++; continue; }
    const has4Bucket = list.some((t) => (t.hybridQuantity ?? 0) > 0 || (t.unclassifiedQuantity ?? 0) > 0);
    if (has4Bucket) { skipped += list.length; continue; }

    const genesis = list.find((t) => t.referenceType === 'PUT_AWAY' && t.referenceId === grn.id);
    if (!genesis) { ambiguous.push({ grnId: grn.id, reason: 'Missing genesis PUT_AWAY ledger row' }); continue; }

    const hasPriorMov = list.some((t) => t !== genesis && !challanById.has(t.referenceId) && movById.has(t.referenceId));
    const verifiedAtGenesis = resolveStoredCompositionVerified({
      isCompositionVerified: (grn as unknown as { isCompositionVerified?: boolean | null }).isCompositionVerified ?? null,
      bagType: grn.bagType, bags: grn.bags, smallBags: grn.smallBags, bigBags: grn.bigBags,
    });

    if (isHybridBagCategory(grn.bagType) && !hasPriorMov) {
      let bal = 0;
      const cand: BucketUpdate[] = [];
      let valid = true;
      for (const t of list) {
        const qty = sumLedgerBuckets(t);
        bal += t.transactionType === 'INWARD_PUTAWAY' ? qty : -qty;
        if (bal < 0) { valid = false; break; }
        cand.push({ id: t.id, smallQuantity: 0, bigQuantity: 0, hybridQuantity: qty, unclassifiedQuantity: 0 });
      }
      if (!valid) { ambiguous.push({ grnId: grn.id, reason: 'Negative running Hybrid balance' }); continue; }
      for (const t of list) backups.push({ id: t.id, smallQuantity: t.smallQuantity, bigQuantity: t.bigQuantity, hybridQuantity: t.hybridQuantity ?? 0, unclassifiedQuantity: t.unclassifiedQuantity ?? 0 });
      updates.push(...cand);
      continue;
    }

    if (!verifiedAtGenesis && !hasPriorMov && genesis.smallQuantity === grn.bags && genesis.bigQuantity === 0) {
      let bal = 0;
      const cand: BucketUpdate[] = [];
      let valid = true;
      for (const t of list) {
        const qty = sumLedgerBuckets(t);
        bal += t.transactionType === 'INWARD_PUTAWAY' ? qty : -qty;
        if (bal < 0 || (t !== genesis && !challanById.has(t.referenceId))) { valid = false; break; }
        cand.push({ id: t.id, smallQuantity: 0, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: qty });
      }
      if (!valid) { ambiguous.push({ grnId: grn.id, reason: 'Non-delivery movement or negative unclassified balance' }); continue; }
      for (const t of list) backups.push({ id: t.id, smallQuantity: t.smallQuantity, bigQuantity: t.bigQuantity, hybridQuantity: t.hybridQuantity ?? 0, unclassifiedQuantity: t.unclassifiedQuantity ?? 0 });
      updates.push(...cand);
      continue;
    }

    if (hasPriorMov && !verifiedAtGenesis) {
      ambiguous.push({ grnId: grn.id, reason: 'Contains internal movements with unverified origin composition' });
      continue;
    }
    skipped += list.length;
  }
  return { updates, backups, skipped, ambiguous };
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const allowLive = process.argv.includes('--allow-live');
  const backupFile = argValue('--backup-file');
  const rollbackFile = argValue('--rollback');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required');

  assertSafeDatabaseTarget(uri);
  const dbName = uri.split('?')[0].slice(uri.split('?')[0].lastIndexOf('/') + 1);
  if (apply && dbName === 'cold_storage' && !allowLive) {
    throw new Error('Refusing --apply on live "cold_storage" without --allow-live');
  }
  await connectToDatabase(uri);

  if (rollbackFile) {
    const entries = JSON.parse(fs.readFileSync(rollbackFile, 'utf8')) as BackupEntry[];
    if (!apply) { logger.info(`[DRY RUN] Rollback would restore ${entries.length} rows`); await mongoose.disconnect(); return; }
    for (const e of entries) {
      await InventoryTransactionModel.updateOne({ id: e.id }, { $set: { smallQuantity: e.smallQuantity, bigQuantity: e.bigQuantity, hybridQuantity: e.hybridQuantity, unclassifiedQuantity: e.unclassifiedQuantity } }).exec();
    }
    logger.info(`Rollback restored ${entries.length} ledger rows`);
    await mongoose.disconnect();
    return;
  }

  const { updates, backups, skipped, ambiguous } = await runChronologicalClassification();
  logger.info(`Pre-flight: recoverable=${updates.length}, skipped=${skipped}, ambiguous=${ambiguous.length}`);
  if (ambiguous.length > 0) logger.warn(`Flagged ambiguous GRNs (untouched): ${JSON.stringify(ambiguous.slice(0, 20))}`);
  if (backupFile && backups.length > 0) fs.writeFileSync(backupFile, JSON.stringify(backups, null, 2));

  if (apply && updates.length > 0) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        for (const u of updates) {
          await InventoryTransactionModel.updateOne(
            { id: u.id },
            { $set: { smallQuantity: u.smallQuantity, bigQuantity: u.bigQuantity, hybridQuantity: u.hybridQuantity, unclassifiedQuantity: u.unclassifiedQuantity } },
            { session },
          ).exec();
        }
      });
    } finally {
      await session.endSession();
    }
    logger.info(`Applied ${updates.length} 4-bucket updates`);
  }
  await mongoose.disconnect();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { logger.error(err); process.exit(1); });
}
