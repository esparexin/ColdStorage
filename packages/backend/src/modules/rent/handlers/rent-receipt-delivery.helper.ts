import { isRepackFamilyBillId, isRepackLaborBillId, type CreditedChallanItem } from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { RentPaymentModel } from '../../../database/models/rent-payment.model.js';
import {
  reconcileDeliveriesWithPayments,
  resolveCreditedChallansForPayment,
} from '../../delivery/handlers/delivery-settlement-reconciliation.helper.js';

export interface ResolvedReceiptDeliveryInfo {
  challanNumber?: string;
  gpNumber?: string;
  deliveryDate?: Date;
  deliveryBags?: number;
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
  let deliveryObligation: number | undefined;
  let deliveryPaid: number | undefined;
  let deliveryRemaining: number | undefined;
  let traceDetails: string | undefined;
  let creditedChallans: CreditedChallanItem[] | undefined;
  let isRepacking = false;

  if (deliveryId) {
    const delDoc = await DeliveryChallanModel.findOne({ id: deliveryId, facilityId }).lean();
    if (delDoc) {
      isRepacking = isRepackLaborBillId(delDoc.id);
      challanNumber = delDoc.challanNumber;
      gpNumber = delDoc.gpNumber ?? undefined;
      deliveryDate = delDoc.date;
      deliveryBags = (delDoc.smallBags ?? 0) + (delDoc.bigBags ?? 0);
      deliveryObligation = delDoc.rentCharge ?? 0;
      const allDelPayments = await RentPaymentModel.find({ facilityId, deliveryId: delDoc.id }).lean();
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
      DeliveryChallanModel.find({ facilityId, grnId: paymentContext.grnId, status: 'ISSUED' }).lean(),
      RentPaymentModel.find({ facilityId, grnId: paymentContext.grnId }).lean(),
    ]);

    const hasRepack = challanDocs.some((c) => isRepackFamilyBillId(c.id));
    const grnDoc = hasRepack
      ? await GrnModel.findOne({ id: paymentContext.grnId, facilityId }).select('rentAmount hamaliAmount').lean()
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
      let totalObligation = 0;
      let totalReconPaid = 0;
      let totalReconRemaining = 0;
      for (const c of credited) {
        const doc = challanDocMap.get(c.id);
        if (doc) totalBags += (doc.smallBags ?? 0) + (doc.bigBags ?? 0);
        totalObligation += c.rentCharge;
        const recon = reconMap.get(c.id);
        totalReconPaid += recon?.rentTotalPaid ?? c.amountCredited;
        totalReconRemaining += recon?.rentRemainingBalance ?? 0;
      }
      deliveryBags = totalBags;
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
          status: c.amountCredited >= c.rentCharge ? 'Settled' : 'Partially Paid',
        };
      });

      if (credited.every((c) => isRepackLaborBillId(c.id))) isRepacking = true;
      const breakdown = credited.map((c) => `${c.challanNumber || c.id}: ₹${c.amountCredited.toLocaleString('en-IN')}`).join(', ');
      traceDetails = `Consolidated Settlement: ${credited.length} Gate Pass${credited.length > 1 ? 'es' : ''} (${breakdown})`;
    }
  }

  return { challanNumber, gpNumber, deliveryDate, deliveryBags, deliveryObligation, deliveryPaid, deliveryRemaining, traceDetails, creditedChallans, isRepacking };
}

export interface ResolvedReceiptOperationInfo {
  movementType?: string;
  operationDescription?: string;
  traceDetails?: string;
  isHamaliOnly?: boolean;
}

export function resolveReceiptOperationInfo(notes?: string | null, grnNumber?: string): ResolvedReceiptOperationInfo {
  const n = (notes || '').toLowerCase();
  if (n.startsWith('repacking')) {
    return {
      movementType: 'REPACKING',
      operationDescription: notes || 'Repacking',
      traceDetails: `Audit Trace: Op=REPACKING | Lot=${grnNumber || '—'}`,
      isHamaliOnly: true,
    };
  }
  if (n.includes('consignment merge hamali labor') || (n.includes('merge') && n.includes('hamali'))) {
    return {
      movementType: 'MERGE_HAMALI_LABOR',
      operationDescription: notes || 'Consignment Merge Hamali Labor Charges',
      traceDetails: `Audit Trace: Op=MERGE_HAMALI_LABOR | Lot=${grnNumber || '—'}`,
      isHamaliOnly: true,
    };
  }
  if (n.includes('transfer')) {
    return {
      movementType: 'TRANSFER_OWNERSHIP',
      operationDescription: notes || 'Ownership Transfer Settlement',
      traceDetails: `Audit Trace: Op=TRANSFER_OWNERSHIP | Lot=${grnNumber || '—'}`,
    };
  }
  if (n.includes('sorting') || n.includes('repack')) {
    return {
      movementType: 'SORTING_REPACKING',
      operationDescription: notes || 'Sorting & Repacking Settlement',
      traceDetails: `Audit Trace: Op=SORTING_REPACKING | Lot=${grnNumber || '—'}`,
    };
  }
  if (n.includes('merge')) {
    return {
      movementType: 'MERGE',
      operationDescription: notes || 'Merge Settlement',
      traceDetails: `Audit Trace: Op=MERGE | Lot=${grnNumber || '—'}`,
    };
  }
  return {};
}

