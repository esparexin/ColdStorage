import {
  buildGrnStockMetaMap,
  type GrnMergeInInfo,
  type GrnSortDirection,
  type GrnSortField,
  type GrnStatusCounts,
} from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';
import { type LedgerBalance } from '../inventory/ledger-balance.js';
import {
  computeGrnClosingBags,
  NON_DELIVERY_CHALLAN_ID_EXPR,
  resolveMongoGrnSort,
  sortComputedPageIds,
} from './grn-list-query.helper.js';

export async function readDeliveredBagsByGrnIds(
  facilityId: string,
  grnIds: string[],
): Promise<Map<string, number>> {
  if (grnIds.length === 0) return new Map();
  const rows = await DeliveryChallanModel.aggregate<{ _id: string; totalDelivered: number }>([
    { $match: { facilityId, status: 'ISSUED', grnId: { $in: grnIds } } },
    {
      $group: {
        _id: '$grnId',
        totalDelivered: {
          $sum: { $cond: [NON_DELIVERY_CHALLAN_ID_EXPR, 0, { $add: ['$smallBags', '$bigBags'] }] },
        },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, r.totalDelivered]));
}

export async function readFacilityStockStatusSummary(
  facilityId: string,
  loadBalancesMany: (facilityId: string, grnIds: string[]) => Promise<Map<string, LedgerBalance>>,
): Promise<{
  counts: GrnStatusCounts;
  openIds: string[];
  closedIds: string[];
  orderedAllIds: string[];
  balances: Map<string, LedgerBalance>;
}> {
  const rows = await GrnModel.find({ facilityId })
    .sort({ date: -1, createdAt: -1, id: -1 })
    .select('id bags status mergedIntoGrnId mergedIntoGrnNumber')
    .batchSize(5000)
    .lean()
    .exec();
  const balances = await loadBalancesMany(facilityId, rows.map((r) => r.id));
  const openIds: string[] = [];
  const closedIds: string[] = [];
  const orderedAllIds: string[] = [];
  for (const r of rows) {
    orderedAllIds.push(r.id);
    const isMerged = Boolean(r.mergedIntoGrnId || r.mergedIntoGrnNumber);
    const closing = computeGrnClosingBags(isMerged, balances.get(r.id)?.total, r.bags, 0);
    if (r.status === 'CLOSED' || isMerged || closing <= 0) closedIds.push(r.id);
    else openIds.push(r.id);
  }
  return {
    counts: { all: rows.length, open: openIds.length, closed: closedIds.length },
    openIds,
    closedIds,
    orderedAllIds,
    balances,
  };
}

export async function readMergeInMapForDocs(
  facilityId: string,
  docs: Array<{ id: string; grnNumber: string }>,
): Promise<Record<string, GrnMergeInInfo>> {
  if (docs.length === 0) return {};
  const pageIds = docs.map((d) => d.id);
  const pageNumbers = docs.map((d) => d.grnNumber);
  const [sources, outwardRows, movRows] = await Promise.all([
    GrnModel.find({
      facilityId,
      $or: [{ mergedIntoGrnId: { $in: pageIds } }, { mergedIntoGrnNumber: { $in: pageNumbers } }],
    })
      .select('grnNumber mergedIntoGrnId mergedIntoGrnNumber remarks updatedAt')
      .lean()
      .exec(),
    DeliveryChallanModel.aggregate<{ _id: string; lastDate: Date; lastCreated: Date }>([
      { $match: { facilityId, status: 'ISSUED', grnId: { $in: pageIds } } },
      { $match: { $expr: { $not: [NON_DELIVERY_CHALLAN_ID_EXPR] } } },
      { $sort: { date: -1, createdAt: -1 } },
      { $group: { _id: '$grnId', lastDate: { $first: '$date' }, lastCreated: { $first: '$createdAt' } } },
    ]),
    InternalMovementModel.find({
      facilityId,
      $or: [{ targetGrnId: { $in: pageIds } }, { grnId: { $in: pageIds } }, { sourceGrnIds: { $in: pageIds } }],
    })
      .select('movementType movementDate createdAt grnId targetGrnId sourceGrnIds sourceGrnNumbers')
      .sort({ movementDate: 1, createdAt: 1 })
      .lean()
      .exec(),
  ]);
  return buildGrnStockMetaMap({ pageIds, sources, outwardRows, movRows });
}

export async function fetchPagedGrnDocs(params: {
  facilityId: string;
  filter: Record<string, unknown>;
  skip: number;
  limit: number;
  sortBy?: GrnSortField;
  sortDir?: GrnSortDirection;
  deliveredMap?: Map<string, number>;
  closingMap?: Map<string, number>;
  loadBalancesMany: (facilityId: string, grnIds: string[]) => Promise<Map<string, { total: number }>>;
}) {
  const { facilityId, filter, skip, limit, sortBy, sortDir, loadBalancesMany } = params;
  const mongoSort = resolveMongoGrnSort(sortBy, sortDir);
  if (mongoSort) {
    const [docs, total] = await Promise.all([
      GrnModel.find(filter).sort(mongoSort).skip(skip).limit(limit).lean().exec(),
      GrnModel.countDocuments(filter).exec(),
    ]);
    return { docs, total };
  }

  const lightRows = await GrnModel.find(filter)
    .select('id grnNumber bags status date createdAt updatedAt remarks mergedIntoGrnId mergedIntoGrnNumber')
    .lean()
    .exec();
  const total = lightRows.length;
  const allIds = lightRows.map((r) => r.id);
  const [deliveredAll, closingAll, mergeInAll] = await Promise.all([
    params.deliveredMap ? Promise.resolve(params.deliveredMap) : readDeliveredBagsByGrnIds(facilityId, allIds),
    params.closingMap
      ? Promise.resolve(params.closingMap)
      : loadBalancesMany(facilityId, allIds).then((bal) => new Map(Array.from(bal.entries()).map(([k, v]) => [k, v.total]))),
    sortBy === 'type' || sortBy === 'closureDate' ? readMergeInMapForDocs(facilityId, lightRows) : Promise.resolve(undefined),
  ]);

  const pageIds = sortComputedPageIds(lightRows, sortBy!, sortDir, deliveredAll, closingAll, mergeInAll).slice(skip, skip + limit);
  const rawDocs = pageIds.length > 0 ? await GrnModel.find({ facilityId, id: { $in: pageIds } }).lean().exec() : [];
  const docById = new Map(rawDocs.map((d) => [d.id, d]));
  return { docs: pageIds.map((id) => docById.get(id)!).filter(Boolean), total };
}
