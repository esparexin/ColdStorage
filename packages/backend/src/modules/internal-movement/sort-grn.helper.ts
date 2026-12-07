import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  calculateMonthlyElapsedCycles,
  extensionPeriodKey,
  resolveEffectiveGrnRentType,
  resolveSeasonalElapsedPeriods,
  resolveTotalRentObligation,
  resolveUncompletedPeriodKeys,
  toExcludedPeriodKeys,
  type RentPayment,
  type SortGrnInput,
} from '@cold-storage/contracts';
import type { GrnDoc } from '../../database/models/grn.model.js';
import { CommodityModel } from '../../database/models/commodity.model.js';
import { RentExtensionModel } from '../../database/models/rent-extension.model.js';
import { counterService } from '../common/counter.service.js';
import { computeFirstSeasonHamali, resolveEffectiveHamaliRate } from '../common/hamali-resolution.js';
import { computeMovementHistoricalNetRent } from './movement-historical-rent.helper.js';
import { rentRepository, toPaymentEntity } from '../rent/rent.repository.js';
import { insertInternalMovementChallanBill, resolveUnbilledSettlementDelta } from './movement-challan.helper.js';
import { finalizeCompletedExtensions } from './handlers/movement-extensions.helper.js';

export interface SortHistoricalDueResult {
  billedAmount: number;
  resultPayment?: RentPayment;
  resultReceiptNumber?: string;
  resultDeliveryId?: string;
  resultChallanNumber?: string;
}

/**
 * Resolves completed historical rent due prior to sorting (persisting completed post-origin
 * extensions so future movements never double-bill), issues a `del-srt-` Rent Bill first when
 * dues exist, and records an optional Cash Memo (`RRCPT-`) linked to that `deliveryId`.
 */
export async function settleSortHistoricalDue(params: {
  facilityId: string;
  grn: GrnDoc;
  balTotal: number;
  balSmall: number;
  balBig: number;
  input: SortGrnInput;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<SortHistoricalDueResult> {
  const { facilityId, grn, balTotal, balSmall, balBig, input, userId, session } = params;
  const now = new Date();

  const outwardInfo = await rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session);
  const existingExtensions = await RentExtensionModel.find({ facilityId, grnId: grn.id }, null, { session }).lean().exec();
  const commodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
  const hamaliShare = computeFirstSeasonHamali(grn.bags, commodity, grn.hamaliRate, grn.hamaliAmount);
  if (grn.hamaliAmount == null) {
    grn.hamaliRate = resolveEffectiveHamaliRate(grn.hamaliRate, commodity);
    grn.hamaliAmount = hamaliShare;
  }

  const isHybrid = input.confirmedBagType === 'Hybrid';
  const confSmall = isHybrid ? balTotal : (input.confirmedSmallBags ?? grn.smallBags ?? balSmall);
  const confBig = isHybrid ? 0 : (input.confirmedBigBags ?? grn.bigBags ?? balBig);

  await finalizeCompletedExtensions({
    facilityId,
    grn: {
      id: grn.id,
      grnNumber: grn.grnNumber,
      date: grn.date,
      commodityId: grn.commodityId,
      bagType: grn.bagType,
      rentType: grn.rentType,
      bags: grn.bags,
      rentAmount: grn.rentAmount,
      rentMonths: grn.rentMonths,
      bagPrice: input.bagPrice ?? grn.bagPrice,
      smallBagPrice: input.seasonalBagPrice ?? grn.smallBagPrice,
      bigBagPrice: input.monthlyBagPrice ?? grn.bigBagPrice,
    },
    confSmall,
    confBig,
    totalBags: balTotal,
    isHybrid,
    effectiveBagType: input.confirmedBagType,
    hybridSeasonalOverride: input.seasonalBagPrice,
    hybridMonthlyOverride: input.monthlyBagPrice,
    hybridFlatOverride: input.bagPrice,
    movementDate: now,
    billedKeys: toExcludedPeriodKeys(existingExtensions),
    existing: existingExtensions.map((e) => ({ seasonYear: e.seasonYear, period: e.period })),
    userId,
    session,
  });

  const allExtensions = await RentExtensionModel.find({ facilityId, grnId: grn.id }, null, { session }).lean().exec();

  const billedKeys = toExcludedPeriodKeys(allExtensions);
  const uncompletedKeys = resolveUncompletedPeriodKeys(grn.date, now);
  const sortingExcludedKeys = Array.from(new Set([...billedKeys, ...uncompletedKeys]));

  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType,
    inwardDate: grn.date,
    asOfDate: now,
  });
  const isSeasonal = effectiveRentType === 'Seasonal';
  const elapsed = isSeasonal ? resolveSeasonalElapsedPeriods(grn.date, now) : [];
  const completedMonthlyCycles =
    effectiveRentType === 'Monthly' ? Math.max(0, calculateMonthlyElapsedCycles(grn.date, now) - 1) : 1;
  const hasCompletedPeriods = isSeasonal
    ? elapsed.some((p) => !sortingExcludedKeys.includes(p.key))
    : completedMonthlyCycles > 0;

  const historicalRentAmount = !hasCompletedPeriods
    ? 0
    : !isSeasonal
      ? (grn.rentAmount ?? 0)
      : (grn.rentAmount ?? 0) > 0
        ? Number(grn.rentAmount)
        : await computeMovementHistoricalNetRent({
            grn: {
              id: grn.id, grnNumber: grn.grnNumber, date: grn.date, rentType: grn.rentType,
              commodityId: grn.commodityId, bagType: isHybrid ? 'Hybrid' : grn.bagType,
              smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
              bagPrice: grn.bagPrice, hamaliRate: grn.hamaliRate,
            },
            bagType: isHybrid ? 'Hybrid' : grn.bagType,
            bagCategory: isHybrid ? 'Hybrid' : undefined,
            bagPrice: isHybrid ? (input.bagPrice ?? grn.bagPrice) : undefined,
            seasonalBagPrice: isHybrid ? (input.seasonalBagPrice ?? grn.smallBagPrice) : undefined,
            monthlyBagPrice: isHybrid ? (input.monthlyBagPrice ?? grn.bigBagPrice) : undefined,
            withdrawal: { smallBags: confSmall, bigBags: confBig },
            quantity: isHybrid ? balTotal : undefined,
            deliveryDate: now,
            session,
            excludePeriodKeys: sortingExcludedKeys,
            hamaliShare,
          });

  const historicalExtensions = allExtensions
    .filter((e) => !uncompletedKeys.includes(extensionPeriodKey(e.seasonYear, e.period)))
    .map((e) => e.finalAmount);

  const historicalHamaliShare = hasCompletedPeriods ? hamaliShare : 0;

  const historicalTotalDue = resolveTotalRentObligation({
    rentType: effectiveRentType,
    rentAmount: historicalRentAmount,
    outwardRentCharges: outwardInfo.total,
    transferCharges: outwardInfo.transferTotal,
    sortCharges: outwardInfo.sortTotal,
    mergeCharges: outwardInfo.mergeTotal,
    repackCharges: outwardInfo.repackTotal,
    extensionAmounts: historicalExtensions,
    hamaliShare: historicalHamaliShare,
  });

  const outstandingHistoricalDue = await resolveUnbilledSettlementDelta({
    facilityId,
    grnId: grn.id,
    totalObligation: historicalTotalDue,
    session,
  });
  let resultPayment: RentPayment | undefined;
  let resultReceiptNumber: string | undefined;
  let resultDeliveryId: string | undefined;
  let resultChallanNumber: string | undefined;

  const billedHamaliPortion = Math.min(outstandingHistoricalDue, historicalHamaliShare);
  const billedNetPortion = Number(Math.max(0, outstandingHistoricalDue - billedHamaliPortion).toFixed(2));
  const challanSmallBags = confSmall + confBig > 0 ? confSmall : balTotal;
  const challanBigBags = confSmall + confBig > 0 ? confBig : 0;
  const bill = await insertInternalMovementChallanBill({
    idPrefix: 'del-srt',
    facilityId,
    grnId: grn.id,
    grnNumber: grn.grnNumber,
    customerId: grn.customerId,
    customerName: grn.customerName,
    commodityId: grn.commodityId,
    commodityName: grn.commodityName,
    chamber: grn.chamber || 'N/A',
    bagType: grn.bagType,
    smallBags: challanSmallBags,
    bigBags: challanBigBags,
    marks: grn.partyMark ?? grn.storageMark ?? null,
    rentCharge: outstandingHistoricalDue,
    remarks: `Sorting Step 1 Rent Bill (Lot ${grn.grnNumber})`,
    date: now,
    userId,
    session,
    movementId: grn.activeMovementId ?? null,
    billScope: 'MOVEMENT_SETTLEMENT',
    billedHamaliRate: billedHamaliPortion > 0 ? (grn.activeMovementId && grn.activeHamaliRate != null ? grn.activeHamaliRate : resolveEffectiveHamaliRate(grn.hamaliRate, commodity)) : 0,
    billedHamaliBags: billedHamaliPortion > 0 ? balTotal : 0,
    billedNetRentAmount: billedNetPortion,
    billedHamaliAmount: billedHamaliPortion,
  });
  resultDeliveryId = bill.deliveryId;
  resultChallanNumber = bill.challanNumber;

  if (outstandingHistoricalDue > 0 && input.paymentDecision !== 'AGREED_PENDING') {
    const receiptNumber = await counterService.generateRentReceiptNumber(facilityId, now, session);
    const paymentDoc = await rentRepository.createPayment({
      id: `rp-${randomUUID()}`,
      facilityId,
      grnId: grn.id,
      grnNumber: grn.grnNumber,
      customerId: grn.customerId,
      customerName: grn.customerName,
      deliveryId: bill.deliveryId,
      challanNumber: bill.challanNumber,
      receiptNumber,
      amountPaid: outstandingHistoricalDue,
      paymentMode: input.paymentMode ?? 'Cash',
      paymentDate: now,
      notes: input.paymentNotes?.trim() || `Settled prior to sorting & repacking (Lot ${grn.grnNumber})`,
      createdBy: userId,
    }, session);
    resultPayment = toPaymentEntity(paymentDoc);
    resultReceiptNumber = receiptNumber;
  }

  return {
    billedAmount: outstandingHistoricalDue,
    resultPayment,
    resultReceiptNumber,
    resultDeliveryId,
    resultChallanNumber,
  };
}
