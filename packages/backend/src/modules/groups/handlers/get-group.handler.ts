import type { Grn, Group, GroupStockSummary } from '@cold-storage/contracts';
import { CustomerModel } from '../../../database/models/customer.model.js';
import { GroupModel } from '../../../database/models/group.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { computeGrnClosingBags } from '../../grn/grn-list-query.helper.js';
import { toGrnEntity } from '../../grn/grn.mappers.js';
import { projectActiveRent } from '../../grn/grn.service.js';
import { readLedgerStockSnapshotsMany } from '../../inventory/ledger-balance.js';
import { toGroupEntity } from '../group.mappers.js';

export async function getGroupById(
  facilityId: string,
  groupId: string,
): Promise<{ group: Group; stockSummary: GroupStockSummary; memberGrns: Grn[] } | null> {
  const doc = await GroupModel.findOne({ id: groupId, facilityId }).lean().exec();
  if (!doc) return null;

  const [memberDocs, customerDoc] = await Promise.all([
    GrnModel.find({ facilityId, groupId }).sort({ date: -1, createdAt: -1 }).lean().exec(),
    doc.customerId ? CustomerModel.findOne({ id: doc.customerId }).select('name').lean().exec() : Promise.resolve(null),
  ]);

  const grnIds = memberDocs.map((d) => d.id);
  const snapshots = await readLedgerStockSnapshotsMany(facilityId, grnIds);

  let totalBags = 0;
  let smallBags = 0;
  let bigBags = 0;

  const balances = new Map<string, NonNullable<ReturnType<typeof snapshots.get>>['balance']>();
  const rawGrns: Grn[] = memberDocs.map((d) => {
    const snap = snapshots.get(d.id);
    if (snap) {
      balances.set(d.id, snap.balance);
      totalBags += snap.balance.total;
      smallBags += snap.balance.smallBags;
      bigBags += snap.balance.bigBags;
    }
    const netDelivered = snap?.netDelivered.total ?? 0;
    const isMergedSource = Boolean(d.mergedIntoGrnId || d.mergedIntoGrnNumber);
    const closing = computeGrnClosingBags(isMergedSource, snap?.balance.total, d.bags, netDelivered);
    return toGrnEntity(d, { netDeliveredBags: netDelivered, closingBags: closing });
  });

  const stockSummary: GroupStockSummary = { totalBags, smallBags, bigBags };
  const group = toGroupEntity(doc, { grnCount: grnIds.length, stockSummary, customerName: customerDoc?.name });
  const memberGrns = await projectActiveRent(rawGrns, balances);

  return { group, stockSummary, memberGrns };
}
