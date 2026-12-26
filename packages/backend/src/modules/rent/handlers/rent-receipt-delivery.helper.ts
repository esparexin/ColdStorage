import {
  isSeparateRentBill,
  isRepackLaborBillId,
  type CreditedChallanItem,
} from '@cold-storage/contracts';
export { resolveReceiptOperationInfo, type ResolvedReceiptOperationInfo } from './rent-receipt-format.helper.js';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { RentPaymentModel, type RentPaymentDoc } from '../../../database/models/rent-payment.model.js';
import {
  reconcileDeliveriesWithPayments,
  resolveCreditedChallansForPayment,
} from '../../delivery/handlers/delivery-settlement-reconciliation.helper.js';

export interface ResolvedReceiptDeliveryInfo {
  challanNumber?: string;
  gpNumber?: string;
  deliveryDate?: Date;
  deliveryBags?: number;
  deliverySmallBags?: number;
  deliveryBigBags?: number;
  deliveryObligation?: number;
  deliveryPaid?: number;
  deliveryRemaining?: number;
  traceDetails?: string;
  creditedChallans?: CreditedChallanItem[];
  isRepacking?: boolean;
}

export interface PaymentDeliveryContext {
  paymentId?: string;
  grnId?: string;
  preloadedChallans?: DeliveryChallanDoc[];
  preloadedPayments?: RentPaymentDoc[];
  grn?: { rentAmount?: number | null; hamaliAmount?: number | null };
}

export async function resolveReceiptDeliveryInfo(
  facilityId: string,
  deliveryId: string | null | undefined,
  fallbackChallanNumber?: string | null,
  fallbackGpNumber?: string | null,
  paymentContext?: PaymentDeliveryContext,
): Promise<ResolvedReceiptDeliveryInfo> {
  let challanNumber = fallbackChallanNumber ?? undefined;
  let gpNumber = fallbackGpNumber ?? undefined;
  let deliveryDate: Date | undefined;
  let deliveryBags: number | undefined;
  let deliverySmallBags: number | undefined;
  let deliveryBigBags: number | undefined;
  let deliveryObligation: number | undefined;
  let deliveryPaid: number | undefined;
  let deliveryRemaining: number | undefined;
  let traceDetails: string | undefined;
  let creditedChallans: CreditedChallanItem[] | undefined;
  let isRepacking = false;

  if (deliveryId && !(paymentContext?.grnId && paymentContext.paymentId)) {
    const delDoc =
      paymentContext?.preloadedChallans?.find((c) => c.id === deliveryId) ??
      (await DeliveryChallanModel.findOne({ id: deliveryId, facilityId }).lean());
    if (delDoc) {
      isRepacking = isRepackLaborBillId(delDoc.id);
      challanNumber = delDoc.challanNumber;
      gpNumber = delDoc.gpNumber ?? undefined;
      deliveryDate = delDoc.date;
      deliverySmallBags = delDoc.smallBags ?? 0;
      deliveryBigBags = delDoc.bigBags ?? 0;
      deliveryBags = deliverySmallBags + deliveryBigBags;
      deliveryObligation = delDoc.rentCharge ?? 0;
      const allDelPayments = paymentContext?.preloadedPayments
        ? paymentContext.preloadedPayments.filter((p) => p.deliveryId === delDoc.id)
        : await RentPaymentModel.find({ facilityId, deliveryId: delDoc.id }).lean();
      const delPaid = allDelPayments.reduce((s, p) => s + p.amountPaid, 0);
      deliveryPaid = Number(delPaid.toFixed(2));
      deliveryRemaining = Math.max(0, Number(((delDoc.rentCharge ?? 0) - delPaid).toFixed(2)));
      creditedChallans = [
        {
          challanNumber: delDoc.challanNumber,
          gpNumber: delDoc.gpNumber ?? null,
          date: delDoc.date,
          bags: deliveryBags ?? 0,
          rentCharge: delDoc.rentCharge ?? 0,
          amountCredited: delPaid,
          status: deliveryRemaining === 0 ? 'Settled' : 'Partially Paid',
        },
      ];
    }
  } else if (paymentContext?.grnId && paymentContext?.paymentId) {
    const [challanDocs, payments] = await Promise.all([
      paymentContext.preloadedChallans
        ? Promise.resolve(paymentContext.preloadedChallans)
        : DeliveryChallanModel.find({ facilityId, grnId: paymentContext.grnId, status: 'ISSUED' }).lean(),
      paymentContext.preloadedPayments
        ? Promise.resolve(paymentContext.preloadedPayments)
        : RentPaymentModel.find({ facilityId, grnId: paymentContext.grnId }).lean(),
    ]);

    const hasSeparateBill = challanDocs.some(isSeparateRentBill);
    const grnDoc = hasSeparateBill
      ? paymentContext.grn ?? await GrnModel.findOne({ id: paymentContext.grnId, facilityId }).select('rentAmount hamaliAmount').lean()
      : null;
    const prior = grnDoc && (grnDoc.rentAmount ?? 0) > 0 ? (grnDoc.rentAmount ?? 0) + (grnDoc.hamaliAmount ?? 0) : 0;

    const credited = resolveCreditedChallansForPayment(paymentContext.paymentId, challanDocs, payments, {
      priorNonChallanObligation: prior,
    });
    const reconMap = reconcileDeliveriesWithPayments(challanDocs, payments, { priorNonChallanObligation: prior });

    if (credited.length > 0) {
      const challanDocMap = new Map(challanDocs.map((c) => [c.id, c]));
      challanNumber = credited.map((c) => c.challanNumber || c.id).join(', ');
      gpNumber = credited.map((c) => c.gpNumber).filter(Boolean).join(', ') || undefined;

      const latestTime = Math.max(...credited.map((c) => new Date(c.date).getTime()));
      deliveryDate = new Date(latestTime);

      let totalBags = 0;
      let totalSmallBags = 0;
      let totalBigBags = 0;
      let totalObligation = 0;
      let totalReconPaid = 0;
      let totalReconRemaining = 0;
      for (const c of credited) {
        const doc = challanDocMap.get(c.id);
        if (doc) {
          totalSmallBags += doc.smallBags ?? 0;
          totalBigBags += doc.bigBags ?? 0;
          totalBags += (doc.smallBags ?? 0) + (doc.bigBags ?? 0);
        }
        totalObligation += c.rentCharge;
        const recon = reconMap.get(c.id);
        totalReconPaid += recon?.rentTotalPaid ?? c.amountCredited;
        totalReconRemaining += recon?.rentRemainingBalance ?? 0;
      }
      deliveryBags = totalBags;
      deliverySmallBags = totalSmallBags;
      deliveryBigBags = totalBigBags;
      deliveryObligation = Number(totalObligation.toFixed(2));
      deliveryPaid = Number(totalReconPaid.toFixed(2));
      deliveryRemaining = Number(totalReconRemaining.toFixed(2));

      creditedChallans = credited.map((c) => {
        const doc = challanDocMap.get(c.id);
        return {
          challanNumber: c.challanNumber || c.id,
          gpNumber: c.gpNumber ?? null,
          date: new Date(c.date),
          bags: doc ? (doc.smallBags ?? 0) + (doc.bigBags ?? 0) : 0,
          rentCharge: c.rentCharge,
          amountCredited: c.amountCredited,
          status: (reconMap.get(c.id)?.rentRemainingBalance ?? (c.rentCharge - c.amountCredited)) <= 0 ? 'Settled' : 'Partially Paid',
        };
      });

      if (credited.every((c) => isRepackLaborBillId(c.id))) isRepacking = true;
      const breakdown = credited.map((c) => `${c.challanNumber || c.id}: ₹${c.amountCredited.toLocaleString('en-IN')}`).join(', ');
      traceDetails = credited.length > 1
        ? `Consolidated Settlement: ${credited.length} Gate Passes (${breakdown})`
        : breakdown;
    }
  }

  return {
    challanNumber, gpNumber, deliveryDate, deliveryBags, deliverySmallBags, deliveryBigBags,
    deliveryObligation, deliveryPaid, deliveryRemaining, traceDetails, creditedChallans, isRepacking,
  };
}

