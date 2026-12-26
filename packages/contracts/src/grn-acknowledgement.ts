import { z } from 'zod';
import { bagTypeSchema } from './bags.js';
import { chamberTextSchema, rentalAmountSchema } from './common.js';
import { grnNumberSchema } from './identifiers.js';
import { inwardReceiptNumberSchema, loanStatusSchema, rentTypeSchema, grnStatusSchema } from './grn.js';

/**
 * Inward receipt acknowledgement projection.
 *
 * A read model of the receipt handed to the depositor. It carries the stored composition, never
 * a recomputed one, so the document always states what was actually recorded.
 */
export const grnAcknowledgementSchema = z.object({
  grnId: z.string().min(1),
  facilityId: z.string().min(1),
  grnNumber: grnNumberSchema,
  inwardReceiptNumber: inwardReceiptNumberSchema,
  inwardDate: z.date(),
  customer: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
  }),
  commodity: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
  }),
  storageLocation: z.object({
    chamber: chamberTextSchema,
  }),
bagAccounting: z.object({
      bags: z.number().int().positive(),
      bagType: bagTypeSchema,
      bagPrice: z.number().nullable().optional(),
      smallBagPrice: z.number().nullable().optional(),
      bigBagPrice: z.number().nullable().optional(),
      smallBags: z.number().int().min(0),
      bigBags: z.number().int().min(0),
      smallBagWeight: z.number().positive().nullable().optional(),
      bigBagWeight: z.number().positive().nullable().optional(),
    }),
  rentTerms: z.object({
    rentType: rentTypeSchema,
    /** Informational only; not used to finalize monthly subscription/payment. */
    rentMonths: z.number().int().nullable().optional(),
    rentAmount: rentalAmountSchema,
  }),
  transport: z.object({
    gpNumber: z.string().nullable().optional(),
    storageMark: z.string().nullable().optional(),
    partyMark: z.string().nullable().optional(),
    marks: z.string().nullable().optional(),
    vehicleNumber: z.string().nullable().optional(),
  }),
  remarks: z.string().nullable().optional(),
  status: grnStatusSchema,
  bondNumber: z.string().nullable().optional(),
  isBondForLoan: z.boolean().optional(),
  issuedBy: z.string().min(1),
  issuedAt: z.date(),
});

export type GrnAcknowledgement = z.infer<typeof grnAcknowledgementSchema>;

export const grnProfileTabSchema = z.enum([
  'ALL',
  'ACTIVE',
  'PARTIAL',
  'PENDING_PAYMENT',
  'CLOSED',
  'MERGED',
]);

export type GrnProfileTab = z.infer<typeof grnProfileTabSchema>;

export const grnSortFieldSchema = z.enum([
  'date',
  'grnNumber',
  'customerName',
  'commodityName',
  'bags',
  'balance',
  'closingBags',
  'netDeliveredBags',
  'status',
  'loanStatus',
  'type',
  'closureDate',
  'mergedDate',
]);

export type GrnSortField = z.infer<typeof grnSortFieldSchema>;

export const grnSortDirectionSchema = z.enum(['asc', 'desc']);
export type GrnSortDirection = z.infer<typeof grnSortDirectionSchema>;

export interface GrnStatusCounts {
  all: number;
  open: number;
  closed: number;
}

export type GrnStockActivityType = 'OUTWARD' | 'REPACK' | 'TRANSFER_OWNERSHIP' | 'MERGE_OUT' | 'MERGE_IN';

export type GrnStockMovementKind = 'merge-out' | 'merge-in' | 'outward' | 'repack' | 'transfer' | 'none';

export interface GrnMergeInInfo {
  sourceNumbers: string[];
  date: string | null;
  lastActivityType?: GrnStockActivityType | null;
  lastActivityDate?: string | null;
}

export interface GrnStockMovementResolution {
  kind: GrnStockMovementKind;
  label: string;
  date: string | Date | null;
}

export function resolveGrnStockMovement(
  row: {
    status: string;
    netDeliveredBags?: number | null;
    mergedIntoGrnId?: string | null;
    mergedIntoGrnNumber?: string | null;
    remarks?: string | null;
    updatedAt?: string | Date | null;
  },
  stockMeta?: GrnMergeInInfo,
): GrnStockMovementResolution {
  const isMergedSource = Boolean(row.mergedIntoGrnId || row.mergedIntoGrnNumber);
  if (isMergedSource) {
    const match = row.remarks ? row.remarks.match(/on\s+(\d{4}-\d{2}-\d{2})/) : null;
    return {
      kind: 'merge-out',
      label: 'MergeOut',
      date: stockMeta?.lastActivityDate ?? stockMeta?.date ?? match?.[1] ?? row.updatedAt ?? null,
    };
  }
  if (stockMeta?.lastActivityType === 'REPACK') {
    return { kind: 'repack', label: 'Repack', date: stockMeta.lastActivityDate ?? null };
  }
  if (stockMeta?.lastActivityType === 'TRANSFER_OWNERSHIP') {
    return { kind: 'transfer', label: 'Transfer', date: stockMeta.lastActivityDate ?? null };
  }
  if (stockMeta?.lastActivityType === 'OUTWARD') {
    return { kind: 'outward', label: 'Outward', date: stockMeta.lastActivityDate ?? row.updatedAt ?? null };
  }
  if (stockMeta && stockMeta.sourceNumbers.length > 0) {
    return {
      kind: 'merge-in',
      label: `MERGE IN: ${stockMeta.sourceNumbers.join(', ')}`,
      date: stockMeta.date ?? stockMeta.lastActivityDate ?? null,
    };
  }
  if (row.status === 'CLOSED' || (row.netDeliveredBags ?? 0) > 0) {
    return { kind: 'outward', label: 'Outward', date: stockMeta?.lastActivityDate ?? row.updatedAt ?? null };
  }
  return { kind: 'none', label: '', date: null };
}

export function buildGrnStockMetaMap(params: {
  pageIds: string[];
  sources: Array<{ grnNumber: string; mergedIntoGrnId?: string | null; mergedIntoGrnNumber?: string | null; remarks?: string | null; updatedAt?: Date | string | null }>;
  outwardRows: Array<{ _id: string; lastDate?: Date | string | null; lastCreated?: Date | string | null }>;
  movRows: Array<{
    movementType: string; movementDate: Date | string; createdAt?: Date | string | null;
    grnId?: string | null; targetGrnId?: string | null; sourceGrnIds?: string[]; sourceGrnNumbers?: string[];
  }>;
}): Record<string, GrnMergeInInfo> {
  const map: Record<string, GrnMergeInInfo> = {};
  const rank = new Map<string, { day: string; ts: number }>();
  const setAct = (key: string, type: GrnStockActivityType, d?: Date | string | null, c?: Date | string | null) => {
    if (!d) return;
    const dt = new Date(d);
    const day = dt.toISOString().slice(0, 10);
    const ts = c ? new Date(c).getTime() : dt.getTime();
    const prev = rank.get(key);
    if (!prev || day > prev.day || (day === prev.day && ts >= prev.ts)) {
      rank.set(key, { day, ts });
      const entry = map[key] ?? { sourceNumbers: [], date: null };
      entry.lastActivityType = type;
      entry.lastActivityDate = dt.toISOString();
      map[key] = entry;
    }
  };
  for (const src of params.sources) {
    const match = src.remarks?.match(/on\s+(\d{4}-\d{2}-\d{2})/);
    const dateVal = match?.[1] ?? (src.updatedAt ? new Date(src.updatedAt).toISOString() : null);
    for (const key of [src.mergedIntoGrnNumber, src.mergedIntoGrnId].filter(Boolean) as string[]) {
      const entry = map[key] ?? { sourceNumbers: [], date: dateVal };
      if (!entry.sourceNumbers.includes(src.grnNumber)) entry.sourceNumbers.push(src.grnNumber);
      if (!entry.date && dateVal) entry.date = dateVal;
      map[key] = entry;
    }
  }
  const pageIdSet = new Set(params.pageIds);
  for (const out of params.outwardRows) setAct(out._id, 'OUTWARD', out.lastDate, out.lastCreated);
  for (const m of params.movRows) {
    if (m.movementType === 'MERGE') {
      if (m.targetGrnId && pageIdSet.has(m.targetGrnId)) {
        const entry = map[m.targetGrnId] ?? { sourceNumbers: [], date: new Date(m.movementDate).toISOString() };
        for (const sn of m.sourceGrnNumbers ?? []) if (!entry.sourceNumbers.includes(sn)) entry.sourceNumbers.push(sn);
        entry.date = new Date(m.movementDate).toISOString();
        map[m.targetGrnId] = entry;
        setAct(m.targetGrnId, 'MERGE_IN', m.movementDate, m.createdAt);
      }
      for (const sid of m.sourceGrnIds ?? []) if (pageIdSet.has(sid)) setAct(sid, 'MERGE_OUT', m.movementDate, m.createdAt);
    } else if (m.movementType === 'REPACK') {
      for (const rid of [m.targetGrnId, m.grnId, ...(m.sourceGrnIds ?? [])].filter((x): x is string => Boolean(x && pageIdSet.has(x)))) {
        setAct(rid, 'REPACK', m.movementDate, m.createdAt);
      }
    } else if (m.movementType === 'TRANSFER_OWNERSHIP' && m.grnId && pageIdSet.has(m.grnId)) {
      setAct(m.grnId, 'TRANSFER_OWNERSHIP', m.movementDate, m.createdAt);
    }
  }
  return map;
}

const optionalBooleanQuery = z.preprocess((val) => {
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return val;
}, z.boolean().optional());

export const grnQuerySchema = z.object({
  customerId: z.string().optional(),
  commodityId: z.string().optional(),
  chamber: z.string().trim().max(20).optional(),
  status: grnStatusSchema.optional(),
  tab: z
    .preprocess((val) => (typeof val === 'string' ? val.trim().toUpperCase() : val), grnProfileTabSchema)
    .optional(),
  groupId: z.string().trim().optional(),
  grnNumber: z.string().trim().max(32).optional(),
  search: z.string().trim().max(100).optional(),
  isBondForLoan: optionalBooleanQuery,
  loanStatus: loanStatusSchema.optional(),
  sortBy: grnSortFieldSchema.optional(),
  sortDir: grnSortDirectionSchema.optional(),
  includeStockMeta: optionalBooleanQuery,
  includeCounts: optionalBooleanQuery,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(20),
});

export type GrnQuery = z.infer<typeof grnQuerySchema>;
