import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  extensionPeriodKey,
  resolveInclusiveBillingBreakdown,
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
import { computeExpectedDeliveryRent } from '../delivery/handlers/delivery-rent.helper.js';
import { rentRepository, toPaymentEntity } from '../rent/rent.repository.js';

/** Resolves historical rent due prior to sorting and records optional settlement payment. */
export async function settleSortHistoricalDue(params: {
  facilityId: string;
  grn: GrnDoc;
  balTotal: number;
  balSmall: number;
  balBig: number;
  input: SortGrnInput;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<{ billedAmount: number; resultPayment?: RentPayment; resultReceiptNumber?: string }> {
  const { facilityId, grn, balTotal, balSmall, balBig, input, userId, session } = params;

  const outwardInfo = await rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session);
  const extensions = await RentExtensionModel.find({ facilityId, grnId: grn.id }, null, { session }).lean().exec();
  const commodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
  const hamaliShare = computeFirstSeasonHamali(grn.bags, commodity, extensions, grn.hamaliRate, grn.hamaliAmount);
  if (grn.hamaliAmount == null) {
    grn.hamaliRate = resolveEffectiveHamaliRate(grn.hamaliRate, commodity);
    grn.hamaliAmount = hamaliShare;
  }

  const payments = await rentRepository.findPaymentsByGrnId(facilityId, grn.id, session);
  const totalPaid = payments.reduce((sum, p) => sum + p.amountPaid, 0);

  const billedKeys = toExcludedPeriodKeys(extensions);
  const uncompletedKeys = resolveUncompletedPeriodKeys(grn.date, new Date());
  const sortingExcludedKeys = Array.from(new Set([...billedKeys, ...uncompletedKeys]));

  const isSeasonal = grn.rentType === 'Seasonal' || grn.rentType === 'Seasonal_3M';
  const elapsed = isSeasonal ? resolveSeasonalElapsedPeriods(grn.date, new Date()) : [];
  const hasCompletedPeriods = elapsed.some((p) => !sortingExcludedKeys.includes(p.key));

  const isHybrid = input.confirmedBagType === 'Hybrid';
  const confSmall = isHybrid ? balTotal : (input.confirmedSmallBags ?? grn.smallBags ?? balSmall);
  const confBig = isHybrid ? 0 : (input.confirmedBigBags ?? grn.bigBags ?? balBig);

  let historicalRentAmount = 0;
  if (isSeasonal && hasCompletedPeriods) {
    try {
      const { expectedRentCharge, hamaliIncludedInExpectedRent } = await computeExpectedDeliveryRent({
        grn: {
          id: grn.id, grnNumber: grn.grnNumber, date: grn.date, rentType: grn.rentType, commodityId: grn.commodityId,
          smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice, hamaliRate: grn.hamaliRate,
        },
        withdrawal: { smallBags: confSmall, bigBags: confBig },
        quantity: isHybrid ? balTotal : undefined,
        deliveryDate: new Date(),
        session,
        excludePeriodKeys: sortingExcludedKeys,
      });
      const billing = resolveInclusiveBillingBreakdown({
        grossRentTotal: expectedRentCharge,
        bags: 1,
        hamaliRate: hamaliShare,
        hasBilledStoragePeriod: expectedRentCharge > 0 && hamaliIncludedInExpectedRent,
        isRatesInclusiveOfHamali: hamaliIncludedInExpectedRent,
      });
      const resolvedBaseRent = billing.additionalHamaliAmount === 0 ? billing.netStorageRent : expectedRentCharge;
      historicalRentAmount = resolvedBaseRent > 0 ? resolvedBaseRent : (grn.rentAmount ?? 0);
    } catch {
      historicalRentAmount = grn.rentAmount ?? 0;
    }
  } else if (!isSeasonal) {
    historicalRentAmount = grn.rentAmount ?? 0;
  }

  const historicalExtensions = extensions
    .filter((e) => !uncompletedKeys.includes(extensionPeriodKey(e.seasonYear, e.period)))
    .map((e) => e.finalAmount);

  const historicalHamaliShare = hasCompletedPeriods || !isSeasonal ? hamaliShare : 0;

  const historicalTotalDue = resolveTotalRentObligation({
    rentType: grn.rentType,
    rentAmount: historicalRentAmount,
    outwardRentCharges: outwardInfo.total,
    transferCharges: outwardInfo.transferTotal,
    repackCharges: outwardInfo.repackTotal,
    extensionAmounts: historicalExtensions,
    hamaliShare: historicalHamaliShare,
  });

  const outstandingHistoricalDue = Math.max(0, Number((historicalTotalDue - totalPaid).toFixed(2)));
  let resultPayment: RentPayment | undefined;
  let resultReceiptNumber: string | undefined;

  if (outstandingHistoricalDue > 0) {
    const receiptNumber = await counterService.generateRentReceiptNumber(facilityId, new Date(), session);
    const paymentDoc = await rentRepository.createPayment({
      id: `rp-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
      customerId: grn.customerId, customerName: grn.customerName, receiptNumber,
      amountPaid: outstandingHistoricalDue, paymentMode: input.paymentMode ?? 'Cash', paymentDate: new Date(),
      notes: input.paymentNotes?.trim() || `Settled prior to sorting & repacking (Lot ${grn.grnNumber})`, createdBy: userId,
    }, session);
    resultPayment = toPaymentEntity(paymentDoc);
    resultReceiptNumber = receiptNumber;
  }

  return { billedAmount: outstandingHistoricalDue, resultPayment, resultReceiptNumber };
}
