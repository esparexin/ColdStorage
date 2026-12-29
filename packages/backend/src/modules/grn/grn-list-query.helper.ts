import {
  CHALLAN_ID_REGEX_PATTERNS, resolveGrnStockMovement,
  type GrnMergeInInfo, type GrnQuery, type GrnSortDirection, type GrnSortField,
} from '@cold-storage/contracts';
import { GrnModel } from '../../database/models/grn.model.js';
import { readDeliveredBagsByGrnIds, readMergeInMapForDocs } from './grn-stock-query.helper.js';

// Completed stock bills are additive to outward rent. Legacy settlement totals remain floors.
const priorStock = { $eq: ['$billScope', 'PRIOR_STOCK'] };
export const CHALLAN_KIND_REGEX_EXPRS = {
  isRepackId: { $or: [priorStock, { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.repackFamily } }] },
  isTransferId: { $and: [{ $not: [priorStock] }, { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.transfer } }] },
  isSortId: { $and: [{ $not: [priorStock] }, { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.sorting } }] },
  isMergeId: { $and: [{ $not: [priorStock] }, { $regexMatch: { input: '$id', regex: CHALLAN_ID_REGEX_PATTERNS.merge } }] },
};

export const NON_DELIVERY_CHALLAN_ID_EXPR = {
  $or: [
    CHALLAN_KIND_REGEX_EXPRS.isRepackId,
    CHALLAN_KIND_REGEX_EXPRS.isTransferId,
    CHALLAN_KIND_REGEX_EXPRS.isSortId,
    CHALLAN_KIND_REGEX_EXPRS.isMergeId,
  ],
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildGrnListFilter(
  facilityId: string,
  query: GrnQuery,
  targetIds?: string[],
): Record<string, unknown> {
  const filter: Record<string, unknown> = { facilityId };

  if (targetIds !== undefined) {
    filter.id = { $in: targetIds };
  } else if (query.status) {
    filter.status = query.status;
  }
  if (query.customerId) filter.customerId = query.customerId;
  if (query.commodityId) filter.commodityId = query.commodityId;
  if (query.chamber) filter.chamber = query.chamber;
  if (query.groupId) filter.groupId = query.groupId;
  if (query.grnNumber) filter.grnNumber = query.grnNumber;
  if (query.isBondForLoan === true) filter.isBondForLoan = true;
  else if (query.isBondForLoan === false) filter.isBondForLoan = { $ne: true };
  if (query.loanStatus) filter.loanStatus = query.loanStatus;

  const trimmedSearch = query.search?.trim();
  if (trimmedSearch) {
    const regex = { $regex: escapeRegExp(trimmedSearch), $options: 'i' };
    filter.$or =
      query.isBondForLoan === true
        ? [{ grnNumber: regex }, { customerName: regex }, { loanBankName: regex }, { loanReferenceNumber: regex }]
        : [{ grnNumber: regex }, { customerName: regex }, { commodityName: regex }, { gpNumber: regex }, { vehicleNumber: regex }, { chamber: regex }];
  }

  return filter;
}

const DB_SORT_FIELDS: Partial<Record<GrnSortField, string>> = {
  date: 'date',
  grnNumber: 'grnNumber',
  customerName: 'customerName',
  commodityName: 'commodityName',
  bags: 'bags',
  status: 'status',
  loanStatus: 'loanStatus',
};

export function resolveMongoGrnSort(
  sortBy?: GrnSortField,
  sortDir?: GrnSortDirection,
): Record<string, 1 | -1> | null {
  const dir: 1 | -1 = sortDir === 'asc' ? 1 : -1;
  if (!sortBy || sortBy === 'date') {
    return { date: dir, createdAt: dir, id: dir };
  }
  const dbField = DB_SORT_FIELDS[sortBy];
  if (!dbField) return null;
  return { [dbField]: dir, date: -1, createdAt: -1, id: dir };
}

export function hasExtraGrnListFilter(query: GrnQuery): boolean {
  return Boolean(
    query.customerId ||
    query.commodityId ||
    query.chamber ||
    query.groupId ||
    query.grnNumber ||
    query.isBondForLoan !== undefined ||
    query.loanStatus ||
    query.search?.trim(),
  );
}

export async function fetchGrnDocsByOrderedIds(
  facilityId: string,
  orderedDescIds: string[],
  skip: number,
  limit: number,
  sortDir?: GrnSortDirection,
) {
  const total = orderedDescIds.length;
  if (total === 0 || skip >= total) return { docs: [], total };
  const pageIds = sortDir === 'asc'
    ? orderedDescIds.slice(Math.max(0, total - skip - limit), total - skip).reverse()
    : orderedDescIds.slice(skip, skip + limit);
  if (pageIds.length === 0) return { docs: [], total };
  const rawDocs = await GrnModel.find({ facilityId, id: { $in: pageIds } }).lean().exec();
  const byId = new Map(rawDocs.map((d) => [d.id, d]));
  return { docs: pageIds.map((id) => byId.get(id)!).filter(Boolean), total };
}

type SortableRow = {
  id: string;
  grnNumber: string;
  bags: number;
  status: string;
  date?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  remarks?: string | null;
  mergedIntoGrnId?: string | null;
  mergedIntoGrnNumber?: string | null;
};

function resolveComputedSortValue(
  row: SortableRow,
  sortBy: GrnSortField,
  deliveredMap: Map<string, number>,
  closingMap: Map<string, number>,
  mergeInMap?: Record<string, GrnMergeInInfo>,
): number | string {
  const delivered = deliveredMap.get(row.id) ?? 0;
  const isMergedSrc = Boolean(row.mergedIntoGrnId || row.mergedIntoGrnNumber);
  if (sortBy === 'netDeliveredBags') return delivered;
  if (sortBy === 'balance' || sortBy === 'closingBags') {
    return isMergedSrc ? 0 : (closingMap.get(row.id) ?? Math.max(0, row.bags - delivered));
  }
  if (sortBy === 'mergedDate') {
    const match = row.remarks?.match(/\[MERGED(?:\s+into\s+(?:GRN\s+)?[^\s]+)?\s+on\s+([^:\]]+)/i);
    const ms = match?.[1] ? new Date(match[1].trim()).getTime() : 0;
    return Number.isNaN(ms) ? 0 : ms;
  }
  const resolved = resolveGrnStockMovement({ ...row, netDeliveredBags: delivered }, mergeInMap?.[row.id] ?? mergeInMap?.[row.grnNumber]);
  if (sortBy === 'type') return resolved.label;
  return resolved.date ? new Date(resolved.date).getTime() : 0;
}

export function computeGrnClosingBags(
  isMergedSource: boolean, ledgerTotal: number | undefined, bags: number, netDelivered: number,
): number {
  if (isMergedSource) return 0;
  return ledgerTotal !== undefined && ledgerTotal >= 0 ? ledgerTotal : Math.max(0, bags - netDelivered);
}

export async function fetchPagedGrnDocs(params: {
  facilityId: string; filter: Record<string, unknown>; skip: number; limit: number;
  sortBy?: GrnSortField; sortDir?: GrnSortDirection;
  deliveredMap?: Map<string, number>; closingMap?: Map<string, number>;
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
    .lean().exec();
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

export function sortComputedPageIds(
  rows: SortableRow[],
  sortBy: GrnSortField,
  sortDir: GrnSortDirection | undefined,
  deliveredMap: Map<string, number>,
  closingMap: Map<string, number>,
  mergeInMap?: Record<string, GrnMergeInInfo>,
): string[] {
  const mult = sortDir === 'asc' ? 1 : -1;
  return [...rows]
    .sort((a, b) => {
      const av = resolveComputedSortValue(a, sortBy, deliveredMap, closingMap, mergeInMap);
      const bv = resolveComputedSortValue(b, sortBy, deliveredMap, closingMap, mergeInMap);
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
      else cmp = String(av).localeCompare(String(bv), undefined, { sensitivity: 'base' });
      if (cmp !== 0) return cmp * mult;
      const dCmp = (b.date ? new Date(b.date).getTime() : 0) - (a.date ? new Date(a.date).getTime() : 0);
      if (dCmp !== 0) return dCmp;
      return mult * a.id.localeCompare(b.id);
    })
    .map((r) => r.id);
}
