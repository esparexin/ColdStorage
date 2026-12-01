import { groupQuerySchema, type Group, type GroupQueryInput } from '@cold-storage/contracts';
import { CustomerModel } from '../../../database/models/customer.model.js';
import { GroupModel } from '../../../database/models/group.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { readLedgerBalanceMany } from '../../inventory/ledger-balance.js';
import { toGroupEntity } from '../group.mappers.js';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listGroups(
  facilityId: string,
  query: GroupQueryInput = {},
): Promise<{ items: Group[]; total: number; page: number; limit: number }> {
  const parsed = groupQuerySchema.parse(query);
  const filter: Record<string, unknown> = { facilityId };

  if (parsed.customerId) {
    filter.customerId = parsed.customerId;
  }
  if (parsed.search && parsed.search.trim()) {
    filter.name = { $regex: escapeRegExp(parsed.search.trim()), $options: 'i' };
  }

  const page = Math.max(1, parsed.page || 1);
  const limit = Math.min(100, Math.max(1, parsed.limit || 20));
  const skip = (page - 1) * limit;
  const sortDir = parsed.sortDir === 'asc' ? 1 : -1;

  let docs: Array<Awaited<ReturnType<typeof GroupModel.findOne>> & { id: string; customerId?: string | null; name: string }>;
  let total: number;
  let precomputedMembers: Array<{ id: string; groupId?: string | null }> | null = null;

  if (parsed.sortBy === 'grnCount') {
    const allDocs = await GroupModel.find(filter).sort({ createdAt: -1 }).lean().exec();
    total = allDocs.length;
    const allGroupIds = allDocs.map((d) => d.id);
    const allMemberGrns = allGroupIds.length > 0
      ? await GrnModel.find({ facilityId, groupId: { $in: allGroupIds } }).select('id groupId').lean().exec()
      : [];
    const counts = new Map<string, number>();
    for (const m of allMemberGrns) {
      if (m.groupId) counts.set(m.groupId, (counts.get(m.groupId) ?? 0) + 1);
    }
    const sorted = [...allDocs].sort((a, b) => {
      const diff = ((counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0)) * sortDir;
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });
    docs = sorted.slice(skip, skip + limit) as typeof docs;
    const pageIds = new Set(docs.map((d) => d.id));
    precomputedMembers = allMemberGrns.filter((m) => m.groupId && pageIds.has(m.groupId));
  } else {
    const sortField = parsed.sortBy === 'name' ? 'name' : 'createdAt';
    const [pagedDocs, totalCount] = await Promise.all([
      GroupModel.find(filter).sort({ [sortField]: sortDir }).skip(skip).limit(limit).lean().exec(),
      GroupModel.countDocuments(filter).exec(),
    ]);
    docs = pagedDocs as typeof docs;
    total = totalCount;
  }

  const groupIds = docs.map((d) => d.id);
  const customerIds = Array.from(
    new Set(docs.map((d) => d.customerId).filter((c): c is string => Boolean(c))),
  );
  const [memberGrns, customerDocs] = await Promise.all([
    precomputedMembers !== null
      ? Promise.resolve(precomputedMembers)
      : groupIds.length > 0
        ? GrnModel.find({ facilityId, groupId: { $in: groupIds } }).select('id groupId').lean().exec()
        : Promise.resolve([]),
    customerIds.length > 0
      ? CustomerModel.find({ id: { $in: customerIds } }).select('id name').lean().exec()
      : Promise.resolve([]),
  ]);

  const customerNameMap = new Map(customerDocs.map((c) => [c.id, c.name]));
  const memberMap = new Map<string, string[]>();
  for (const gId of groupIds) {
    memberMap.set(gId, []);
  }
  for (const m of memberGrns) {
    if (m.groupId) {
      const list = memberMap.get(m.groupId) || [];
      list.push(m.id);
      memberMap.set(m.groupId, list);
    }
  }

  const allGrnIds = memberGrns.map((m) => m.id);
  const balanceMap = await readLedgerBalanceMany(facilityId, allGrnIds);

  const items = docs.map((doc) => {
    const gGrnIds = memberMap.get(doc.id) || [];
    let totalBags = 0;
    let smallBags = 0;
    let bigBags = 0;

    for (const gId of gGrnIds) {
      const bal = balanceMap.get(gId);
      if (bal) {
        totalBags += bal.total;
        smallBags += bal.smallBags;
        bigBags += bal.bigBags;
      }
    }

    return toGroupEntity(doc as Parameters<typeof toGroupEntity>[0], {
      grnCount: gGrnIds.length,
      stockSummary: { totalBags, smallBags, bigBags },
      customerName: doc.customerId ? customerNameMap.get(doc.customerId) : undefined,
    });
  });

  return { items, total, page, limit };
}
