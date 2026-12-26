import { sumLedgerBuckets, type ChamberStock, type CommodityStock, type RecentActivityItem } from '@cold-storage/contracts';

export function projectChamberStock(
  byChamber: Array<{ _id: string; totalBags: number }>,
): ChamberStock[] {
  return byChamber
    .filter((row) => row.totalBags > 0)
    .map((row) => ({ chamber: row._id, totalBags: row.totalBags }))
    .sort((a, b) => b.totalBags - a.totalBags);
}

export function projectCommodityBreakdown(
  byCommodity: Array<{ _id: string; totalBags: number }>,
  commodityMap: Map<string, string>,
): CommodityStock[] {
  return byCommodity.map((c) => ({
    commodityId: c._id,
    commodityName: commodityMap.get(c._id) ?? c._id,
    totalBags: c.totalBags,
  }));
}

export function projectRecentActivity(
  recentTxns: Array<{
    id: string;
    transactionType: string;
    grnNumber: string;
    referenceId: string;
    chamber: string;
    createdAt: Date;
    smallQuantity: number;
    bigQuantity: number;
    hybridQuantity?: number;
    unclassifiedQuantity?: number;
  }>,
  challanMap: Map<string, string>,
): RecentActivityItem[] {
  return recentTxns.map((t) => {
    const referenceNumber =
      t.transactionType === 'INWARD_PUTAWAY'
        ? t.grnNumber
        : challanMap.get(t.referenceId) ?? t.referenceId;

    const bags = sumLedgerBuckets(t);
    const breakdown =
      t.bigQuantity > 0 ? ` (${t.smallQuantity} small, ${t.bigQuantity} big)` : '';

    const summary =
      t.transactionType === 'INWARD_PUTAWAY'
        ? `Put away ${bags} bags${breakdown} in chamber ${t.chamber}`
        : `Delivered ${bags} bags${breakdown} via challan ${referenceNumber}`;

    return {
      id: t.id,
      type: t.transactionType as RecentActivityItem['type'],
      referenceNumber,
      chamber: t.chamber,
      date: t.createdAt,
      bags,
      summary,
    };
  });
}
