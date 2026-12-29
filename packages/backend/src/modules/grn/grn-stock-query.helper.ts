import {
  buildGrnStockMetaMap,
  type GrnMergeInInfo,
  type GrnStatusCounts,
} from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { RentExtensionModel } from '../../database/models/rent-extension.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { type LedgerBalance } from '../inventory/ledger-balance.js';
import { ledgerSignedComposition } from '../inventory/ledger-polarity.js';
import { releasedHamaliSum, settlementHamaliSum } from '../rent/rent.repository.js';
import {
  CHALLAN_KIND_REGEX_EXPRS,
  computeGrnClosingBags,
  NON_DELIVERY_CHALLAN_ID_EXPR,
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

export interface GrnDeliveryAggRow {
  _id: string;
  totalDelivered: number;
  outwardHamali: number;
  settlementHamali: number;
  totalRentCharge: number;
  totalTransferCharge: number;
  totalSortCharge: number;
  totalMergeCharge: number;
  totalRepackCharge: number;
}

export async function fetchGrnTabAggregations(params: {
  facilityId: string;
  needDeliveryAgg: boolean;
  needFinanceAggs: boolean;
  scopedIds: string[] | null;
}) {
  const { facilityId, needDeliveryAgg, needFinanceAggs, scopedIds } = params;
  const { isRepackId, isTransferId, isSortId, isMergeId } = CHALLAN_KIND_REGEX_EXPRS;
  const isNonDeliveryId = NON_DELIVERY_CHALLAN_ID_EXPR;
  const hasScopedRows = !scopedIds || scopedIds.length > 0;
  const ledgerMatch = scopedIds ? { facilityId, grnId: { $in: scopedIds } } : { facilityId };
  const challanMatch = scopedIds
    ? { facilityId, status: 'ISSUED', grnId: { $in: scopedIds } }
    : { facilityId, status: 'ISSUED' };

  return Promise.all([
    needDeliveryAgg && hasScopedRows
      ? DeliveryChallanModel.aggregate<GrnDeliveryAggRow>([
          { $match: challanMatch },
          {
            $group: {
              _id: '$grnId',
              totalDelivered: { $sum: { $cond: [isNonDeliveryId, 0, { $add: ['$smallBags', '$bigBags'] }] } },
              outwardHamali: releasedHamaliSum,
              settlementHamali: settlementHamaliSum,
              totalRentCharge: { $sum: { $cond: [isNonDeliveryId, 0, '$rentCharge'] } },
              totalTransferCharge: { $sum: { $cond: [isTransferId, '$rentCharge', 0] } },
              totalSortCharge: { $sum: { $cond: [isSortId, '$rentCharge', 0] } },
              totalMergeCharge: { $sum: { $cond: [isMergeId, '$rentCharge', 0] } },
              totalRepackCharge: { $sum: { $cond: [isRepackId, '$rentCharge', 0] } },
            },
          },
        ])
      : Promise.resolve([] as GrnDeliveryAggRow[]),
    needFinanceAggs
      ? RentPaymentModel.aggregate<{ _id: string; totalPaid: number }>([
          { $match: { facilityId } },
          { $group: { _id: '$grnId', totalPaid: { $sum: '$amountPaid' } } },
        ])
      : Promise.resolve([] as Array<{ _id: string; totalPaid: number }>),
    needFinanceAggs
      ? RentExtensionModel.aggregate<{ _id: string; amounts: number[] }>([
          { $match: { facilityId } },
          { $group: { _id: '$grnId', amounts: { $push: '$finalAmount' } } },
        ])
      : Promise.resolve([] as Array<{ _id: string; amounts: number[] }>),
    hasScopedRows
      ? InventoryTransactionModel.aggregate<{
          _id: string; small: number; big: number; hybrid: number; unclassified: number;
        }>([
          { $match: ledgerMatch },
          {
            $group: {
              _id: '$grnId',
              small: { $sum: ledgerSignedComposition.small },
              big: { $sum: ledgerSignedComposition.big },
              hybrid: { $sum: ledgerSignedComposition.hybrid },
              unclassified: { $sum: ledgerSignedComposition.unclassified },
            },
          },
        ])
      : Promise.resolve([] as Array<{ _id: string; small: number; big: number; hybrid: number; unclassified: number }>),
  ]);
}
