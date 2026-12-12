import type mongoose from 'mongoose';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { ledgerSignedComposition } from './ledger-polarity.js';

// Internal adjustments share the physical transaction types and still affect stock.
const movementReference = /^mov-/;
export const physicalReferenceFilter = { $not: movementReference };
export const physicalReferenceExpr = {
  $not: [{ $regexMatch: { input: { $ifNull: ['$referenceId', ''] }, regex: movementReference } }],
};

/**
 * The single derivation of physical stock.
 * Every balance in the system is the signed sum of the immutable ledger for one GRN.
 * An inward put-away adds bags, an outward delivery removes them, and a reversal restores them.
 * Lives in `modules/inventory` because both delivery and rent modules read it without cross-importing.
 */

/** Available stock for one GRN, per bag type and in total. */
export interface LedgerBalance {
  smallBags: number;
  bigBags: number;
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
}

export function toBalance(small: number, big: number): LedgerBalance {
  return { smallBags: small, bigBags: big, total: small + big };
}

export const EMPTY: LedgerBalance = { smallBags: 0, bigBags: 0, total: 0 };

const SIGNED_SUM_STAGE = { small: { $sum: ledgerSignedComposition.small }, big: { $sum: ledgerSignedComposition.big } };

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
  return row ? toBalance(Number(row.small ?? 0), Number(row.big ?? 0)) : EMPTY;
}

export type LedgerGroupBy = 'commodityId' | 'chamber';

/** Facility stock rolled up by a grouping dimension without clamping negative rows. */
export async function readLedgerGrouped(
  facilityId: string,
  groupBy: LedgerGroupBy,
  session?: mongoose.ClientSession,
): Promise<GroupedLedgerBalance[]> {
  const agg = await InventoryTransactionModel.aggregate<{ _id: string; small: number; big: number }>(
    [{ $match: { facilityId } }, { $group: { _id: `$${groupBy}`, ...SIGNED_SUM_STAGE } }],
    session ? { session } : {},
  );
  return agg.map((row) => ({ key: String(row._id), ...toBalance(Number(row.small ?? 0), Number(row.big ?? 0)) }));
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
    { _id: { first: string; second: string }; small: number; big: number }
  >(
    [
      { $match: { facilityId } },
      {
        $group: {
          _id: { first: `$${first}`, second: `$${second}` },
          small: { $sum: ledgerSignedComposition.small },
          big: { $sum: ledgerSignedComposition.big },
        },
      },
    ],
    session ? { session } : {},
  );

  return agg.map((row) => ({
    first: String(row._id.first),
    second: String(row._id.second),
    ...toBalance(Number(row.small ?? 0), Number(row.big ?? 0)),
  }));
}

/** Net delivered bags for one GRN (outward deliveries). */
export async function readLedgerNetDelivered(facilityId: string, grnId: string, session?: mongoose.ClientSession): Promise<LedgerBalance> {
  const row = await runBalanceAgg({ facilityId, grnId, transactionType: 'OUTWARD_DELIVERY', referenceId: physicalReferenceFilter }, session);
  return row ? toBalance(Math.abs(Number(row.small ?? 0)), Math.abs(Number(row.big ?? 0))) : EMPTY;
}

async function runGrnMapAgg(
  match: Record<string, unknown>,
  mapFn: (small: number, big: number) => LedgerBalance,
  session?: mongoose.ClientSession,
): Promise<Map<string, LedgerBalance>> {
  const agg = await InventoryTransactionModel.aggregate<{ _id: string; small: number; big: number }>(
    [{ $match: match }, { $group: { _id: '$grnId', ...SIGNED_SUM_STAGE } }],
    session ? { session } : {},
  );
  return new Map(agg.map((r) => [String(r._id), mapFn(Number(r.small ?? 0), Number(r.big ?? 0))]));
}

/** Net delivered bags for many GRNs in one batch aggregation for list views. */
export async function readLedgerNetDeliveredMany(facilityId: string, grnIds: string[], session?: mongoose.ClientSession): Promise<Map<string, LedgerBalance>> {
  if (grnIds.length === 0) return new Map();
  return runGrnMapAgg(
    { facilityId, grnId: { $in: grnIds }, transactionType: 'OUTWARD_DELIVERY', referenceId: physicalReferenceFilter },
    (s, b) => toBalance(Math.abs(s), Math.abs(b)),
    session,
  );
}

/** Current ledger stock balance for many GRNs in one aggregation. */
export async function readLedgerBalanceMany(facilityId: string, grnIds: string[], session?: mongoose.ClientSession): Promise<Map<string, LedgerBalance>> {
  if (grnIds.length === 0) return new Map();
  return runGrnMapAgg(
    { facilityId, grnId: { $in: grnIds } },
    (s, b) => toBalance(Math.max(0, s), Math.max(0, b)),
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
    physicalReferenceExpr,
  ],
};

export async function readLedgerStockSnapshotsMany(
  facilityId: string,
  grnIds: string[],
  session?: mongoose.ClientSession,
): Promise<Map<string, LedgerStockSnapshot>> {
  if (grnIds.length === 0) return new Map();
  const agg = await InventoryTransactionModel.aggregate<{
    _id: string; small: number; big: number; deliveredSmall: number; deliveredBig: number;
  }>(
    [
      { $match: { facilityId, grnId: { $in: grnIds } } },
      {
        $group: {
          _id: '$grnId',
          small: { $sum: ledgerSignedComposition.small },
          big: { $sum: ledgerSignedComposition.big },
          deliveredSmall: { $sum: { $cond: [OUTWARD_MATCH_EXPR, ledgerSignedComposition.small, 0] } },
          deliveredBig: { $sum: { $cond: [OUTWARD_MATCH_EXPR, ledgerSignedComposition.big, 0] } },
        },
      },
    ],
    session ? { session } : {},
  );
  return new Map(
    agg.map((row) => [
      String(row._id),
      {
        balance: toBalance(Math.max(0, Number(row.small ?? 0)), Math.max(0, Number(row.big ?? 0))),
        netDelivered: toBalance(Math.abs(Number(row.deliveredSmall ?? 0)), Math.abs(Number(row.deliveredBig ?? 0))),
      },
    ]),
  );
}

/** The inward leg alone: what the GRN put into the chamber, per bag type. */
export async function readLedgerInward(facilityId: string, grnId: string, session?: mongoose.ClientSession): Promise<LedgerBalance> {
  const row = await runBalanceAgg({ facilityId, grnId, transactionType: 'INWARD_PUTAWAY' }, session);
  return row ? toBalance(Number(row.small ?? 0), Number(row.big ?? 0)) : EMPTY;
}