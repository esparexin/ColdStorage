import type { DeliverySummary } from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { toEqId } from '../../../utils/query-sanitizer.js';
import { readLedgerBalance, readLedgerNetDelivered } from '../../inventory/ledger-balance.js';
import { toChallanEntity } from '../delivery.mappers.js';

/** Reads the per-GRN outward bag position and challan list for summary views. */
export async function getDeliverySummary(
  facilityId: string,
  grnId: string,
): Promise<DeliverySummary> {
  // Every read below keys only on (facilityId, grnId), both of which the caller
  // already supplied, so they run concurrently rather than in sequence.
  const [grn, netDelivered, available, challanDocs] = await Promise.all([
    GrnModel.findOne({ id: toEqId(grnId), facilityId: toEqId(facilityId) }).lean().exec(),
    readLedgerNetDelivered(facilityId, grnId),
    readLedgerBalance(facilityId, grnId),
    DeliveryChallanModel.find({ facilityId: toEqId(facilityId), grnId: toEqId(grnId) })
      .sort({ date: -1, createdAt: -1 })
      .lean()
      .exec(),
  ]);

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
