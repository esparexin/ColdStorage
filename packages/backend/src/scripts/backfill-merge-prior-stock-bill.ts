/**
 * Idempotent backfill for MERGE + Repack records created before Target Old-Bags Bill (`del-rpk-old-`) existed.
 * Defaults to DRY RUN; requires `--apply` (and `--allow-live` when targeting `cold_storage`).
 */
import {
  calculateRentAmount,
  isHybridBagCategory,
  resolveEffectiveGrnRentType,
  type BagType,
} from '@cold-storage/contracts';
import { config } from '../config.js';
import { AuditLogModel } from '../database/models/audit-log.model.js';
import { CommodityModel } from '../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { assertSafeDatabaseTarget, connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { commodityRateService } from '../modules/commodities/commodity-rate.service.js';
import { resolveEffectiveHamaliRate } from '../modules/common/hamali-resolution.js';
import { runInTransaction } from '../modules/common/mongo-retry.helper.js';
import { createTargetOldBagsBill, resolveTargetOldBagsBill } from '../modules/internal-movement/target-prior-stock-bill.helper.js';
import { logger } from '../utils/logger.js';

function getArgValue(prefix: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1).trim() : undefined;
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const allowLive = process.argv.includes('--allow-live');
  const filterGrnNumber = getArgValue('--grn-number');
  const uri = process.env.MONGODB_URI || config.mongoUri;
  if (!uri) throw new Error('MONGODB_URI is required');

  assertSafeDatabaseTarget(uri);
  const targetDbName = uri.split('?')[0].split('/').pop() ?? '';
  if (apply && targetDbName === 'cold_storage' && !allowLive) {
    throw new Error('Refusing to write to live database "cold_storage" without --apply --allow-live');
  }

  await connectToDatabase(uri);
  logger.info(apply ? 'MODE: APPLY (writes enabled)' : 'MODE: DRY RUN (read-only preview)');

  const query: Record<string, unknown> = { movementType: 'MERGE' };
  if (filterGrnNumber) query.targetGrnNumber = filterGrnNumber;
  const merges = await InternalMovementModel.find(query).sort({ movementDate: 1 }).lean().exec();

  let candidates = 0;
  for (const mov of merges) {
    if (!mov.targetGrnId) continue;
    const decantTx = await InventoryTransactionModel.findOne({
      facilityId: mov.facilityId,
      grnId: mov.targetGrnId,
      referenceId: mov.id,
      transactionType: 'OUTWARD_DELIVERY',
    }).lean().exec();
    if (!decantTx) continue;

    const existingOldBill = await DeliveryChallanModel.findOne({
      facilityId: mov.facilityId,
      grnId: mov.targetGrnId,
      id: /^del-rpk-old-/,
    }).lean().exec();
    if (existingOldBill) continue;

    const targetGrn = await GrnModel.findOne({ id: mov.targetGrnId, facilityId: mov.facilityId }).lean().exec();
    if (!targetGrn) continue;

    const audit = await AuditLogModel.findOne({
      facilityId: mov.facilityId,
      eventType: 'INTERNAL_MOVEMENT_MERGE',
      'details.billReferences.movementId': mov.id,
    }).lean().exec();
    const prevStock = (audit?.details as { previousStock?: { targetStock?: number; targetSmallBags?: number; targetBigBags?: number } } | undefined)?.previousStock;

    const oldSmall = decantTx.smallQuantity || prevStock?.targetSmallBags || 0;
    const oldBig = decantTx.bigQuantity || prevStock?.targetBigBags || 0;
    const oldTotal = oldSmall + oldBig;
    if (oldTotal <= 0) continue;

    const moveDate = new Date(mov.movementDate);
    const effectiveTargetRentType = resolveEffectiveGrnRentType({
      rentType: targetGrn.rentType, inwardDate: targetGrn.date, asOfDate: moveDate,
    });
    const isTargetHybrid = isHybridBagCategory(decantTx.bagType) || decantTx.bagType === 'Hybrid';
    const effectiveOldBagType: BagType = (isTargetHybrid ? 'Hybrid' : (decantTx.bagType as BagType || 'S/B'));
    const commodity = await CommodityModel.findOne({ id: targetGrn.commodityId }).lean().exec();
    const effectiveHamaliRate = resolveEffectiveHamaliRate(targetGrn.hamaliRate, commodity);

    await runInTransaction(async (session) => {
      const oldBagsBill = await resolveTargetOldBagsBill({
        facilityId: mov.facilityId,
        targetGrn: targetGrn as never,
        effectiveTargetRentType,
        effectiveBagType: effectiveOldBagType,
        isTargetHybrid,
        confirmedTotalBags: oldTotal,
        snapshotSmallBags: isTargetHybrid ? oldTotal : oldSmall,
        snapshotBigBags: isTargetHybrid ? 0 : oldBig,
        effectiveTargetHamaliRate: effectiveHamaliRate,
        moveDate,
        session,
      });

      const isCurrentHybrid = isHybridBagCategory(targetGrn.bagType) || targetGrn.bagType === 'Hybrid';
      const fallbackPair = !isCurrentHybrid && targetGrn.smallBagPrice == null && targetGrn.bigBagPrice == null && targetGrn.bagPrice == null
        ? await commodityRateService.resolvePeriodPair(targetGrn.commodityId, effectiveTargetRentType === 'Monthly' ? 'JANUARY' : 'SEASON', null)
        : null;
      const effSmallPrice = targetGrn.smallBagPrice ?? fallbackPair?.smallRate;
      const effBigPrice = targetGrn.bigBagPrice ?? fallbackPair?.bigRate;
      const newRepackedRent = (targetGrn.rentAmount ?? 0) > 0
        ? targetGrn.rentAmount
        : calculateRentAmount({
          rentType: effectiveTargetRentType,
          bags: targetGrn.bags,
          bagType: targetGrn.bagType,
          smallBags: targetGrn.smallBags,
          bigBags: targetGrn.bigBags,
          bagPrice: isCurrentHybrid ? (targetGrn.bagPrice ?? undefined) : undefined,
          smallBagPrice: isCurrentHybrid ? undefined : effSmallPrice,
          bigBagPrice: isCurrentHybrid ? undefined : effBigPrice,
          rentAmount: targetGrn.rentAmount,
        });

      candidates += 1;
      logger.info(
        `[CANDIDATE] GRN #${targetGrn.grnNumber} (${targetGrn.id}) | Move ${mov.id} (${moveDate.toISOString().slice(0, 10)}) | ` +
        `Old=${oldTotal} bags (S:${oldSmall}, B:${oldBig}) -> del-rpk-old=₹${oldBagsBill?.amount ?? 0} | ` +
        `Repacked=${targetGrn.bags} bags -> rentAmount: ₹${targetGrn.rentAmount} -> ₹${newRepackedRent}`,
      );

      if (!apply) return;

      const createdBill = await createTargetOldBagsBill({
        facilityId: mov.facilityId,
        targetGrn: targetGrn as never,
        moveDate,
        oldBagsBill,
        userId: mov.performedBy || 'system-backfill',
        session,
      });
      const grnUpdates: Record<string, unknown> = {
        hamaliAmount: 0,
        rentAmount: newRepackedRent,
        updatedAt: new Date(),
      };
      if (fallbackPair) {
        grnUpdates.smallBagPrice = fallbackPair.smallRate;
        grnUpdates.bigBagPrice = fallbackPair.bigRate;
      }
      await GrnModel.updateOne({ id: targetGrn.id, facilityId: mov.facilityId }, { $set: grnUpdates }, { session });
      logger.info(`[APPLIED] GRN #${targetGrn.grnNumber} | Created ${createdBill?.challanNumber ?? 'none'} (₹${oldBagsBill?.amount ?? 0}), rentAmount=₹${newRepackedRent}`);
    }, { retry: true });
  }

  logger.info(`Done. Candidates found: ${candidates}`);
  await disconnectDatabase();
}

main().catch(async (err) => {
  logger.error('Backfill failed', { error: err instanceof Error ? err.message : String(err) });
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
