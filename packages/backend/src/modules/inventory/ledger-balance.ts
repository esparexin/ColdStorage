import type mongoose from 'mongoose';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { externalLedgerEntry, ledgerSignedComposition, movementReference } from './ledger-polarity.js';

/**
 * The single derivation of physical stock.
 * Every balance in the system is the signed sum of the immutable ledger for one GRN.
 * An inward put-away adds bags, an outward delivery removes them, and a reversal restores them.
 * Lives in `modules/inventory` because both delivery and rent modules read it without cross-importing.
 */

/** Available stock for one GRN, across all 4 ledger buckets and in total. */
export interface LedgerBalance {
  smallBags: number;
  bigBags: number;
  hybridBags?: number;
  unclassifiedBags?: number;
  total: number;
}

/** Stock rolled up across a facility by a grouping dimension. */
export interface GroupedLedgerBalance extends LedgerBalance {
  key: string;
}

export interface RawCompositionTotals {
  _id: null;
  small: number;
  big: number;
  hybrid: number;
  unclassified: number;
}

export function toBalance(small: number, big: number, hybrid = 0, unclassified = 0): LedgerBalance {
  return { smallBags: small, bigBags: big, hybridBags: hybrid, unclassifiedBags: unclassified, total: small + big + hybrid + unclassified };
}

export const EMPTY: LedgerBalance = { smallBags: 0, bigBags: 0, hybridBags: 0, unclassifiedBags: 0, total: 0 };

const SIGNED_SUM_STAGE = {
  small: { $sum: ledgerSignedComposition.small }, big: { $sum: ledgerSignedComposition.big },
  hybrid: { $sum: ledgerSignedComposition.hybrid }, unclassified: { $sum: ledgerSignedComposition.unclassified },
};

async function runBalanceAgg(
  match: Record<string, unknown>,
  session?: mongoose.ClientSession,
): Promise<RawCompositionTotals | undefined> {
  const agg = await InventoryTransactionModel.aggregate<RawCompositionTotals>(
    [{ $match: match }, { $group: { _id: null, ...SIGNED_SUM_STAGE } }],
    session ? { session } : {},
  );
  return agg[0];
}

/** Available stock for one GRN. `session` enables reading uncommitted balance inside transactions. */
export async function readLedgerBalance(facilityId: string, grnId: string, session?: mongoose.ClientSession): Promise<LedgerBalance> {
  const row = await runBalanceAgg({ facilityId, grnId }, session);
  return row ? toBalance(Number(row.small ?? 0), Number(row.big ?? 0), Number(row.hybrid ?? 0), Number(row.unclassified ?? 0)) : EMPTY;
}

export type LedgerGroupBy = 'commodityId' | 'chamber';

/** Facility stock rolled up by a grouping dimension without clamping negative rows. */
export async function readLedgerGrouped(
  facilityId: string,
  groupBy: LedgerGroupBy,
  session?: mongoose.ClientSession,
): Promise<GroupedLedgerBalance[]> {
  const agg = await InventoryTransactionModel.aggregate<{ _id: string; small: number; big: number; hybrid: number; unclassified: number }>(
    [{ $match: { facilityId } }, { $group: { _id: `$${groupBy}`, ...SIGNED_SUM_STAGE } }],
    session ? { session } : {},
  );
  return agg.map((row) => ({ key: String(row._id), ...toBalance(Number(row.small ?? 0), Number(row.big ?? 0), Number(row.hybrid ?? 0), Number(row.unclassified ?? 0)) }));
}

/** Stock rolled up by a commodity/chamber pair. */
export interface PairedLedgerBalance extends LedgerBalance {
  first: string;
  second: string;
}

/** Facility stock rolled up by two dimensions at once for cross-tabulation. */
export async function readLedgerGroupedPairs(
  facilityId: string,
  first: 'commodityId' | 'chamber',
  second: 'commodityId' | 'chamber',
  session?: mongoose.ClientSession,
): Promise<PairedLedgerBalance[]> {
  const agg = await InventoryTransactionModel.aggregate<
    { _id: { first: string; second: string }; small: number; big: number; hybrid: number; unclassified: number }
  >(
    [
      { $match: { facilityId } },
      {
        $group: {
          _id: { first: `$${first}`, second: `$${second}` },
          ...SIGNED_SUM_STAGE,
        },
      },
    ],
    session ? { session } : {},
  );

  return agg.map((row) => ({
    first: String(row._id.first),
    second: String(row._id.second),
    ...toBalance(Number(row.small ?? 0), Number(row.big ?? 0), Number(row.hybrid ?? 0), Number(row.unclassified ?? 0)),
  }));
}

/** Net delivered bags for one GRN (outward deliveries). */
export async function readLedgerNetDelivered(facilityId: string, grnId: string, session?: mongoose.ClientSession): Promise<LedgerBalance> {
  const row = await runBalanceAgg({ facilityId, grnId, transactionType: 'OUTWARD_DELIVERY', referenceId: { $not: movementReference } }, session);
  return row ? toBalance(Math.abs(Number(row.small ?? 0)), Math.abs(Number(row.big ?? 0)), Math.abs(Number(row.hybrid ?? 0)), Math.abs(Number(row.unclassified ?? 0))) : EMPTY;
}

async function runGrnMapAgg(
  match: Record<string, unknown>,
  mapFn: (small: number, big: number, hybrid: number, unclassified: number) => LedgerBalance,
  session?: mongoose.ClientSession,
): Promise<Map<string, LedgerBalance>> {
  const agg = await InventoryTransactionModel.aggregate<{ _id: string; small: number; big: number; hybrid: number; unclassified: number }>(
    [{ $match: match }, { $group: { _id: '$grnId', ...SIGNED_SUM_STAGE } }],
    session ? { session } : {},
  );
  return new Map(agg.map((r) => [String(r._id), mapFn(Number(r.small ?? 0), Number(r.big ?? 0), Number(r.hybrid ?? 0), Number(r.unclassified ?? 0))]));
}

/** Net delivered bags for many GRNs in one batch aggregation for list views. */
export async function readLedgerNetDeliveredMany(facilityId: string, grnIds: string[], session?: mongoose.ClientSession): Promise<Map<string, LedgerBalance>> {
  if (grnIds.length === 0) return new Map();
  return runGrnMapAgg(
    { facilityId, grnId: { $in: grnIds }, transactionType: 'OUTWARD_DELIVERY', referenceId: { $not: movementReference } },
    (s, b, h, u) => toBalance(Math.abs(s), Math.abs(b), Math.abs(h), Math.abs(u)),
    session,
  );
}

/** Current ledger stock balance for many GRNs in one aggregation. */
export async function readLedgerBalanceMany(facilityId: string, grnIds: string[], session?: mongoose.ClientSession): Promise<Map<string, LedgerBalance>> {
  if (grnIds.length === 0) return new Map();
  return runGrnMapAgg(
    { facilityId, grnId: { $in: grnIds } },
    (s, b, h, u) => toBalance(Math.max(0, s), Math.max(0, b), Math.max(0, h), Math.max(0, u)),
    session,
  );
}

/** Combined stock balance + net delivered snapshots for multiple GRNs in one aggregation pass. */
export interface LedgerStockSnapshot {
  balance: LedgerBalance;
  netDelivered: LedgerBalance;
}

const OUTWARD_MATCH_EXPR = {
  $and: [
    { $eq: ['$transactionType', 'OUTWARD_DELIVERY'] },
    externalLedgerEntry,
  ],
};

export async function readLedgerStockSnapshotsMany(
  facilityId: string,
  grnIds: string[],
  session?: mongoose.ClientSession,
): Promise<Map<string, LedgerStockSnapshot>> {
  if (grnIds.length === 0) return new Map();
  const agg = await InventoryTransactionModel.aggregate<{
    _id: string; small: number; big: number; hybrid: number; unclassified: number;
    deliveredSmall: number; deliveredBig: number; deliveredHybrid: number; deliveredUnclassified: number;
  }>(
    [
      { $match: { facilityId, grnId: { $in: grnIds } } },
      {
        $group: {
          _id: '$grnId', ...SIGNED_SUM_STAGE,
          deliveredSmall: { $sum: { $cond: [OUTWARD_MATCH_EXPR, ledgerSignedComposition.small, 0] } },
          deliveredBig: { $sum: { $cond: [OUTWARD_MATCH_EXPR, ledgerSignedComposition.big, 0] } },
          deliveredHybrid: { $sum: { $cond: [OUTWARD_MATCH_EXPR, ledgerSignedComposition.hybrid, 0] } },
          deliveredUnclassified: { $sum: { $cond: [OUTWARD_MATCH_EXPR, ledgerSignedComposition.unclassified, 0] } },
        },
      },
    ],
    session ? { session } : {},
  );
  return new Map(
    agg.map((row) => [
      String(row._id),
      {
        balance: toBalance(Math.max(0, Number(row.small ?? 0)), Math.max(0, Number(row.big ?? 0)), Math.max(0, Number(row.hybrid ?? 0)), Math.max(0, Number(row.unclassified ?? 0))),
        netDelivered: toBalance(Math.abs(Number(row.deliveredSmall ?? 0)), Math.abs(Number(row.deliveredBig ?? 0)), Math.abs(Number(row.deliveredHybrid ?? 0)), Math.abs(Number(row.deliveredUnclassified ?? 0))),
      },
    ]),
  );
}

/** The inward leg alone: what the GRN put into the chamber, per bucket. */
export async function readLedgerInward(facilityId: string, grnId: string, session?: mongoose.ClientSession): Promise<LedgerBalance> {
  const row = await runBalanceAgg({ facilityId, grnId, transactionType: 'INWARD_PUTAWAY' }, session);
  return row ? toBalance(Number(row.small ?? 0), Number(row.big ?? 0), Number(row.hybrid ?? 0), Number(row.unclassified ?? 0)) : EMPTY;
}