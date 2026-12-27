import { config } from '../../config.js';
import { AssetModel } from '../../database/models/asset.model.js';
import { AuditLogModel } from '../../database/models/audit-log.model.js';
import { CommodityModel } from '../../database/models/commodity.model.js';
import { CommodityRateModel } from '../../database/models/commodity-rate.model.js';
import { CounterModel } from '../../database/models/counter.model.js';
import { CustomerModel } from '../../database/models/customer.model.js';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { FacilityModel } from '../../database/models/facility.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { GroupModel } from '../../database/models/group.model.js';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { RentExtensionModel } from '../../database/models/rent-extension.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { SystemSettingsModel } from '../../database/models/system-settings.model.js';
import { UserModel } from '../../database/models/user.model.js';

/**
 * Collects all business entities in dependency order.
 *
 * Approved exclusions (documented, never silently omitted):
 * - Session records (ephemeral auth, Mongo SSOT) and active JWTs.
 * - BackupLog collection itself (avoids recursive growth).
 * - Role collection is seed-managed via code; roles are re-seeded on boot (see role.service).
 * - Cloudinary binaries: only AssetModel metadata is archived, not image bytes.
 *
 * Every other persisted business collection must appear here and in
 * `backup-collector.coverage.test.ts`. Commodity rates, groups, internal
 * movements and rent extensions were previously omitted (BKP-04).
 */
export const BACKUP_COLLECTOR_KEYS = [
  'systemSettings',
  'users',
  'facilities',
  'customers',
  'commodities',
  'commodityRates',
  'grns',
  'inventoryTransactions',
  'deliveryChallans',
  'rentPayments',
  'rentExtensions',
  'assets',
  'counters',
  'groups',
  'internalMovements',
  'auditLogs',
] as const;

type BackupKey = (typeof BACKUP_COLLECTOR_KEYS)[number];
type LeanQueryFactory = () => {
  lean(): { exec(): Promise<unknown[]>; cursor(opts: { batchSize: number }): AsyncIterable<unknown> };
};

const COLLECTION_QUERY_MAP: Record<BackupKey, LeanQueryFactory> = {
  systemSettings: () => SystemSettingsModel.find(),
  users: () => UserModel.find().select('+passwordHash'),
  facilities: () => FacilityModel.find(),
  customers: () => CustomerModel.find(),
  commodities: () => CommodityModel.find(),
  commodityRates: () => CommodityRateModel.find(),
  grns: () => GrnModel.find(),
  inventoryTransactions: () => InventoryTransactionModel.find(),
  deliveryChallans: () => DeliveryChallanModel.find(),
  rentPayments: () => RentPaymentModel.find(),
  rentExtensions: () => RentExtensionModel.find(),
  assets: () => AssetModel.find(),
  counters: () => CounterModel.find(),
  groups: () => GroupModel.find(),
  internalMovements: () => InternalMovementModel.find(),
  auditLogs: () => AuditLogModel.find(),
};

export async function collectBackupEntities(): Promise<Record<string, unknown>> {
  const results = await Promise.all(
    BACKUP_COLLECTOR_KEYS.map((key) => COLLECTION_QUERY_MAP[key]().lean().exec()),
  );
  return Object.fromEntries(BACKUP_COLLECTOR_KEYS.map((key, idx) => [key, results[idx]]));
}

const yieldEventLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * Streams backup JSON entity collections sequentially using cursors and event-loop yields
 * so large databases do not spike heap memory or block HTTP requests during encryption.
 */
export async function streamBackupArchiveChunks(
  metadata: Record<string, string>,
  onChunk: (chunk: string) => void,
): Promise<void> {
  const chunkDocs = config.backupStreamJsonChunkDocs;
  const cursorBatchSize = config.backupStreamCursorBatchSize;
  onChunk(`{"metadata":${JSON.stringify(metadata)},"entities":{`);
  for (let i = 0; i < BACKUP_COLLECTOR_KEYS.length; i++) {
    const key = BACKUP_COLLECTOR_KEYS[i];
    if (i > 0) onChunk(',');
    onChunk(`${JSON.stringify(key)}:[`);
    const cursor = COLLECTION_QUERY_MAP[key]().lean().cursor({ batchSize: cursorBatchSize });
    let buffer: string[] = [];
    let firstDoc = true;
    for await (const doc of cursor) {
      buffer.push(JSON.stringify(doc));
      if (buffer.length >= chunkDocs) {
        onChunk((firstDoc ? '' : ',') + buffer.join(','));
        firstDoc = false;
        buffer = [];
        await yieldEventLoop();
      }
    }
    if (buffer.length > 0) {
      onChunk((firstDoc ? '' : ',') + buffer.join(','));
    }
    onChunk(']');
  }
  onChunk('}}');
}
