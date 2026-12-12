import { CommodityModel } from '../../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../database/models/inventory-transaction.model.js';
import { physicalReferenceExpr, physicalReferenceFilter } from '../inventory/ledger-balance.js';
import { ledgerBagQuantity, ledgerSignedQuantity } from '../inventory/ledger-polarity.js';

export function getIstMonthlyWindow(date: Date = new Date()): {
  startOfMonth: Date;
  startOfNextMonth: Date;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const yearStr = parts.find((p) => p.type === 'year')?.value ?? '';
  const monthStr = parts.find((p) => p.type === 'month')?.value ?? '';
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  const startOfMonth = new Date(
    `${year}-${String(month).padStart(2, '0')}-01T00:00:00.000+05:30`,
  );
  const nextMonthYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const startOfNextMonth = new Date(
    `${nextMonthYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00.000+05:30`,
  );
  return { startOfMonth, startOfNextMonth };
}

export const APPROVED_RECENT_TYPES = [
  'INWARD_PUTAWAY',
  'OUTWARD_DELIVERY',
] as const;

function monthlyLedgerCond(type: string, start: Date, end: Date) {
  return {
    $cond: [
      { $and: [
        { $eq: ['$transactionType', type] },
        { $gte: ['$createdAt', start] },
        { $lt: ['$createdAt', end] },
        physicalReferenceExpr,
      ] },
      ledgerBagQuantity,
      0,
    ],
  };
}

async function fetchLedgerStockData(
  facilityId: string,
  startOfMonth: Date,
  startOfNextMonth: Date,
) {
  const [facetResult] = await InventoryTransactionModel.aggregate<{
    totals: Array<{ _id: null; totalBags: number; monthlyInward: number; monthlyDelivered: number }>;
    byChamber: Array<{ _id: string; totalBags: number }>;
    byCommodity: Array<{ _id: string; totalBags: number }>;
  }>([
    { $match: { facilityId } },
    {
      $project: {
        _id: 0,
        chamber: 1,
        commodityId: 1,
        transactionType: 1,
        referenceId: 1,
        smallQuantity: 1,
        bigQuantity: 1,
        createdAt: 1,
      },
    },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              totalBags: { $sum: ledgerSignedQuantity },
              monthlyInward: { $sum: monthlyLedgerCond('INWARD_PUTAWAY', startOfMonth, startOfNextMonth) },
              monthlyDelivered: {
                $sum: monthlyLedgerCond('OUTWARD_DELIVERY', startOfMonth, startOfNextMonth),
              },
            },
          },
        ],
        byChamber: [{ $group: { _id: '$chamber', totalBags: { $sum: ledgerSignedQuantity } } }],
        byCommodity: [
          { $group: { _id: '$commodityId', totalBags: { $sum: ledgerSignedQuantity } } },
          { $match: { totalBags: { $gt: 0 } } },
        ],
      },
    },
  ]);

  const totalAgg = facetResult?.totals ?? [];
  const chamberCommodityAgg = [
    {
      byChamber: facetResult?.byChamber ?? [],
      byCommodity: facetResult?.byCommodity ?? [],
    },
  ];

  return { totalAgg, chamberCommodityAgg };
}

export async function fetchStockData(
  facilityId: string,
  startOfMonth: Date,
  startOfNextMonth: Date,
) {
  const { totalAgg, chamberCommodityAgg } = await fetchLedgerStockData(
    facilityId,
    startOfMonth,
    startOfNextMonth,
  );
  const facetResult = chamberCommodityAgg[0] ?? { byChamber: [], byCommodity: [] };
  const commodityIds = facetResult.byCommodity.map((c) => c._id);

  const commodities =
    commodityIds.length > 0
      ? await CommodityModel.find({ id: { $in: commodityIds } })
          .select('id name')
          .lean()
          .exec()
      : [];

  return { totalAgg, facetResult, commodities };
}

export async function fetchGrnCounts(facilityId: string) {
  return GrnModel.aggregate<{ _id: string; count: number }>([
    { $match: { facilityId } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
}

export async function fetchRecentActivityData(facilityId: string) {
  const recentTxns = await InventoryTransactionModel.find({
    facilityId,
    transactionType: { $in: [...APPROVED_RECENT_TYPES] },
    referenceId: physicalReferenceFilter,
  })
    .sort({ createdAt: -1 })
    .limit(10)
    .select('id transactionType grnNumber referenceId chamber createdAt smallQuantity bigQuantity')
    .lean()
    .exec();

  const deliveryIds = recentTxns
    .filter((t) => t.transactionType === 'OUTWARD_DELIVERY')
    .map((t) => t.referenceId);

  const challans =
    deliveryIds.length > 0
      ? await DeliveryChallanModel.find({ facilityId, id: { $in: deliveryIds } })
          .select('id challanNumber')
          .lean()
          .exec()
      : [];

  return { recentTxns, challans };
}