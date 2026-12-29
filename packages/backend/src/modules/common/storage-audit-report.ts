import type { FilterQuery } from 'mongoose';
import {
  resolveEffectiveGrnRentType,
  resolveTotalRentObligation,
  type RentType,
  type StorageOccupancyFilter,
  type StorageOccupancyReport,
  type StorageOccupancyReportItem,
} from '@cold-storage/contracts';
import { GrnModel, type GrnDoc } from '../../database/models/grn.model.js';
import { RentPaymentModel } from '../../database/models/rent-payment.model.js';
import { computeRentBalance } from './rent-balance.js';
import { rentRepository } from '../rent/rent.repository.js';
import { rentExtensionRepository } from '../rent/rent-extension.repository.js';
import { getGrnMovementHistoriesBatch } from './grn-movement-history.js';
import {
  computeMonthlyOccupancyFromHistory,
  computeSeasonalOccupancyFromHistory,
} from './occupancy-rent.js';

export async function generateStorageOccupancyReport(
  facilityId: string,
  filter?: StorageOccupancyFilter,
): Promise<StorageOccupancyReport> {
  const view = filter?.view ?? 'movement';
  const grnQuery: FilterQuery<GrnDoc> = {
    facilityId: { $eq: String(facilityId) },
  };

  if (typeof filter?.grnId === 'string' && filter.grnId.trim()) {
    grnQuery.id = { $eq: filter.grnId.trim() };
  }
  if (typeof filter?.inwardDate === 'string' && filter.inwardDate.trim()) {
    const start = new Date(filter.inwardDate);
    if (!isNaN(start.getTime())) {
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 1);
      grnQuery.date = { $gte: start, $lt: end };
    }
  }

  const grns = await GrnModel.find(grnQuery).sort({ date: 1, grnNumber: 1 }).lean<GrnDoc[]>().exec();

  const totalPaidByGrn = new Map<string, number>();
  let historyMap = new Map<string, Awaited<ReturnType<typeof getGrnMovementHistoriesBatch>> extends Map<string, infer V> ? V : never>();
  let outwardInfoMap = new Map<string, Awaited<ReturnType<typeof rentRepository.getOutwardRentInfoByGrnIdsGrouped>> extends Map<string, infer V> ? V : never>();
  let extensionTotalMap = new Map<string, number>();

  if (grns.length > 0) {
    const grnIds = grns.map((g) => g.id);
    const [paidAgg, batchedHistory, batchedOutward, batchedExtTotals] = await Promise.all([
      RentPaymentModel.aggregate([
        { $match: { facilityId, grnId: { $in: grnIds } } },
        { $group: { _id: '$grnId', total: { $sum: '$amountPaid' } } },
      ]),
      getGrnMovementHistoriesBatch(facilityId, grns),
      rentRepository.getOutwardRentInfoByGrnIdsGrouped(facilityId, grnIds),
      rentExtensionRepository.getExtensionTotalsByGrnIds(facilityId, grnIds),
    ]);
    for (const row of paidAgg) totalPaidByGrn.set(row._id as string, row.total as number);
    historyMap = batchedHistory;
    outwardInfoMap = batchedOutward;
    extensionTotalMap = batchedExtTotals;
  }

  const reportItems: StorageOccupancyReportItem[] = [];

  for (const grn of grns) {
    const history = historyMap.get(grn.id);
    if (!history) continue;

    const effectiveRentType = resolveEffectiveGrnRentType({
      rentType: grn.rentType as RentType,
      inwardDate: grn.date,
    });
    const monthlySummary =
      view === 'monthly' || (view === 'movement' && effectiveRentType !== 'Seasonal')
        ? computeMonthlyOccupancyFromHistory(grn, history)
        : null;
    const seasonalSummary =
      view === 'seasonal' || view === 'movement'
        ? computeSeasonalOccupancyFromHistory(grn, history)
        : null;

    const totalPaid = totalPaidByGrn.get(grn.id) ?? 0;
    const outwardInfo = outwardInfoMap.get(grn.id);
    const totalDue = resolveTotalRentObligation({
      rentType: effectiveRentType,
      rentAmount: grn.rentAmount,
      settlementHamali: outwardInfo?.settlementHamali,
      outwardHamali: outwardInfo?.outwardHamali,
      outwardRentCharges: outwardInfo?.total ?? 0,
      transferCharges: outwardInfo?.transferTotal ?? 0,
      sortCharges: outwardInfo?.sortTotal ?? 0,
      mergeCharges: outwardInfo?.mergeTotal ?? 0,
      repackCharges: outwardInfo?.repackTotal ?? 0,
      extensionAmounts: [extensionTotalMap.get(grn.id) ?? 0],
    });
    const rentBalance = computeRentBalance(totalDue, totalPaid);

    if (view === 'monthly' && monthlySummary) {
      for (const p of monthlySummary.periods) {
        reportItems.push({
          grnId: grn.id,
          grnNumber: grn.grnNumber,
          customerId: grn.customerId,
          customerName: grn.customerName,
          commodityName: grn.commodityName,
          chamber: grn.chamber,
          inwardDate: grn.date,
          outwardDate: p.outwardDate ?? null,
          movementType: 'MONTHLY_OCCUPANCY',
          openingBags: p.openingBags,
          deliveredBags: p.deliveredBags,
          closingBags: p.remainingBags,
          marks: grn.marks ?? null,
          gpNumber: grn.gpNumber ?? null,
          remarks: `Month: ${p.applicableMonth}`,
          month: p.applicableMonth,
          season: null,
          applicableOccupancy: p.occupancyBags,
          calculatedRent: p.calculatedCharge,
          paymentStatus: rentBalance.paymentStatus,
          totalPaid: rentBalance.totalPaid,
          remainingBalance: rentBalance.remainingBalance,
        });
      }
    } else if (view === 'seasonal' && seasonalSummary) {
      reportItems.push({
        grnId: grn.id,
        grnNumber: grn.grnNumber,
        customerId: grn.customerId,
        customerName: grn.customerName,
        commodityName: grn.commodityName,
        chamber: grn.chamber,
        inwardDate: grn.date,
        outwardDate: seasonalSummary.finalOutwardDate ?? null,
        movementType: 'SEASONAL_OCCUPANCY',
        openingBags: grn.bags,
        deliveredBags: seasonalSummary.netDeliveredBags,
        closingBags: seasonalSummary.remainingBags,
        marks: grn.marks ?? null,
        gpNumber: grn.gpNumber ?? null,
        remarks: seasonalSummary.seasonName,
        month: null,
        season: seasonalSummary.seasonName,
        applicableOccupancy: seasonalSummary.bagOccupancy,
        calculatedRent: seasonalSummary.calculatedCharge,
        paymentStatus: rentBalance.paymentStatus,
        totalPaid: rentBalance.totalPaid,
        remainingBalance: rentBalance.remainingBalance,
      });
    } else {
      for (const entry of history.entries) {
        const isOutward = entry.type !== 'INWARD';
        reportItems.push({
          grnId: grn.id,
          grnNumber: grn.grnNumber,
          customerId: grn.customerId,
          customerName: grn.customerName,
          commodityName: grn.commodityName,
          chamber: grn.chamber,
          inwardDate: grn.date,
          outwardDate: isOutward ? entry.date : null,
          movementType: entry.type,
          openingBags: entry.openingBags,
          deliveredBags: entry.deliveredBags,
          closingBags: entry.closingBags,
          marks: entry.marks ?? grn.marks ?? null,
          gpNumber: entry.gpNumber ?? grn.gpNumber ?? null,
          remarks: entry.remarks ?? null,
          month: entry.date.toISOString().slice(0, 7),
          season: seasonalSummary?.seasonName ?? null,
          applicableOccupancy: entry.closingBags,
          calculatedRent:
            effectiveRentType === 'Seasonal'
              ? (seasonalSummary?.calculatedCharge ?? 0)
              : (monthlySummary?.totalOccupancyCharge ?? 0),
          paymentStatus: rentBalance.paymentStatus,
          totalPaid: rentBalance.totalPaid,
          remainingBalance: rentBalance.remainingBalance,
        });
      }
    }
  }

  const filteredItems = reportItems.filter((item) => {
    if (filter?.closingBalance !== undefined && item.closingBags !== filter.closingBalance) {
      return false;
    }
    if (typeof filter?.outwardDate === 'string' && filter.outwardDate.trim()) {
      if (!item.outwardDate) return false;
      const dStr = item.outwardDate.toISOString().slice(0, 10);
      const targetStr = filter.outwardDate.trim().slice(0, 10);
      if (!dStr.startsWith(targetStr)) return false;
    }
    if (typeof filter?.fromDate === 'string' && filter.fromDate.trim()) {
      const from = new Date(filter.fromDate);
      if (!isNaN(from.getTime())) {
        const cmpDate = item.outwardDate ?? item.inwardDate;
        if (cmpDate < from) return false;
      }
    }
    if (typeof filter?.toDate === 'string' && filter.toDate.trim()) {
      const to = new Date(filter.toDate);
      if (!isNaN(to.getTime())) {
        const cmpDate = item.outwardDate ?? item.inwardDate;
        if (cmpDate > to) return false;
      }
    }
    return true;
  });

  return {
    facilityId,
    generatedAt: new Date(),
    view,
    totalRecords: filteredItems.length,
    items: filteredItems,
  };
}
