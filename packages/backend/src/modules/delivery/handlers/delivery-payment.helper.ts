import type mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { resolveTotalRentObligation, type PaymentMode, type RentType } from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { RentPaymentModel } from '../../../database/models/rent-payment.model.js';
import { counterService } from '../../common/counter.service.js';
import { computeFirstSeasonHamali } from '../../common/hamali-resolution.js';
import { rentExtensionRepository } from '../../rent/rent-extension.repository.js';

export interface RecordDeliveryInlinePaymentParams {
  facilityId: string;
  grnId: string;
  grnNumber: string;
  customerId?: string | null;
  customerName?: string | null;
  deliveryId?: string | null;
  challanNumber?: string | null;
  gpNumber?: string | null;
  deliveryDate: Date;
  paymentAmount?: number | null;
  paymentMode?: PaymentMode | null;
  paymentReference?: string | null;
  remainingLiability?: number | null;
  userId: string;
  session: mongoose.ClientSession;
}

export async function recordDeliveryInlinePayment(
  params: RecordDeliveryInlinePaymentParams,
): Promise<{ paidAmount: number; receiptNumber: string | null }> {
  const {
    facilityId,
    grnId,
    grnNumber,
    customerId,
    customerName,
    deliveryId,
    challanNumber,
    gpNumber,
    deliveryDate,
    paymentAmount,
    paymentMode,
    paymentReference,
    remainingLiability,
    userId,
    session,
  } = params;

  if (paymentAmount == null || paymentAmount <= 0) {
    return { paidAmount: 0, receiptNumber: null };
  }

  if (remainingLiability != null && paymentAmount > remainingLiability) {
    throw new Error(
      `Requested payment ₹${paymentAmount} exceeds remaining rent balance of ₹${remainingLiability} for GRN '${grnNumber}'`,
    );
  }

  const receiptNumber = await counterService.generateRentReceiptNumber(
    facilityId,
    deliveryDate,
    session,
  );

  await RentPaymentModel.create(
    [
      {
        id: `rent-pay-${randomUUID()}`,
        facilityId,
        grnId,
        grnNumber,
        customerId: customerId ?? null,
        customerName: customerName ?? null,
        deliveryId: deliveryId ?? null,
        challanNumber: challanNumber ?? null,
        gpNumber: gpNumber ?? null,
        receiptNumber,
        amountPaid: paymentAmount,
        paymentMode: paymentMode ?? 'Cash',
        paymentDate: deliveryDate,
        notes: paymentReference
          ? `Outward settlement: ${paymentReference.trim()}`
          : 'Outward delivery settlement',
        createdBy: userId,
        createdAt: new Date(),
      },
    ],
    { session, ordered: true },
  );

  return { paidAmount: paymentAmount, receiptNumber };
}

/**
 * Derives the total effective rent obligation across all issued challans for closure checking.
 */
export async function resolveEffectiveDeliveryObligation(
  facilityId: string,
  grn: {
    id: string;
    rentType: string;
    rentAmount?: number | null;
    bags: number;
    commodityId: string;
    hamaliRate?: number | null;
    hamaliAmount?: number | null;
  },
  session: mongoose.ClientSession,
): Promise<number> {
  const [commodity, extensions, outwardInfo] = await Promise.all([
    CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec(),
    rentExtensionRepository.findExtensionsByGrn(facilityId, grn.id, session),
    rentRepository.getOutwardRentInfoForGrn(facilityId, grn.id, session),
  ]);

  const hamali = computeFirstSeasonHamali(
    grn.bags,
    commodity,
    grn.hamaliRate,
    grn.hamaliAmount,
  );

  return resolveTotalRentObligation({
    rentType: grn.rentType as RentType,
    rentAmount: grn.rentAmount,
    outwardRentCharges: outwardInfo.total,
    transferCharges: outwardInfo.transferTotal, sortCharges: outwardInfo.sortTotal, mergeCharges: outwardInfo.mergeTotal,
    repackCharges: outwardInfo.repackTotal,
    extensionAmounts: extensions.map((e) => e.finalAmount),
    hamaliShare: hamali,
  });
}
