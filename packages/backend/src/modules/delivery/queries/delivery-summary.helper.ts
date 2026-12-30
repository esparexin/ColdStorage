import type { DeliverySummary } from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { EMPTY, readLedgerStockSnapshotsMany } from '../../inventory/ledger-balance.js';
import { toChallanEntity } from '../delivery.mappers.js';

/** Reads the per-GRN outward bag position and challan list for summary views. */
export async function getDeliverySummary(
  facilityId: string,
  grnId: string,
): Promise<DeliverySummary> {
  // Single ledger aggregation retrieves both balance and netDelivered together with GRN and challans.
  const [grn, snapshotMap, challanDocs] = await Promise.all([
    GrnModel.findOne({ id: toEqId(grnId), facilityId: toEqId(facilityId) }).lean().exec(),
    readLedgerStockSnapshotsMany(facilityId, [grnId]),
    DeliveryChallanModel.find({ facilityId: toEqId(facilityId), grnId: toEqId(grnId) })
      .sort({ date: -1, createdAt: -1 })
      .lean()
      .exec(),
  ]);
  const { balance: available, netDelivered } = snapshotMap.get(grnId) ?? { balance: EMPTY, netDelivered: EMPTY };

  if (!grn) {
    throw new Error(`GRN '${grnId}' not found in facility '${facilityId}'`);
  }

  return {
    grnId: grn.id,
    facilityId: grn.facilityId,
    grnNumber: grn.grnNumber,
    totalReceivedBags: grn.bags,
    netDeliveredBags: netDelivered.total,
    remainingDeliveryBalance: available.total,
    physicallyStoredBags: available.total,
    availableSmallBags: available.smallBags,
    availableBigBags: available.bigBags,
    netDeliveredSmallBags: netDelivered.smallBags,
    netDeliveredBigBags: netDelivered.bigBags,
    grnStatus: grn.status,
    deliveries: challanDocs.map((d) => toChallanEntity(d)),
  };
}
