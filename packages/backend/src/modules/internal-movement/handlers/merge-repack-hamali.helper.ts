import type mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import {
  calculateRepackHamaliSummary,
  resolveCommodityHamaliRate,
  type RentPayment,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { counterService } from '../../common/counter.service.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { toPaymentEntity } from '../../rent/handlers/record-payment.handler.js';

export interface RepackHamaliResolution {
  isRepackingSelected: boolean;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  repackHamaliBags: number;
  repackHamaliRate: number;
  repackHamaliCharge: number;
}

/**
 * Resolves one-time repacking hamali handling charge for explicit repacking during a merge.
 * Respects Immediate ('GENERATE') vs Deferred ('DEFER') selection while preserving `repackHamaliRate`.
 */
export async function resolveMergeRepackHamali(params: {
  commodityId: string;
  targetHamaliRate?: number | null;
  isRepackSelected?: boolean;
  hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  repackedSmallBags?: number | null;
  repackedBigBags?: number | null;
  repackedBagCount?: number | null;
  totalMovedBags: number;
  session: mongoose.ClientSession;
}): Promise<RepackHamaliResolution> {
  const {
    commodityId, targetHamaliRate, isRepackSelected, hamaliGenerationMode, repackedSmallBags,
    repackedBigBags, repackedBagCount, totalMovedBags, session,
  } = params;
  if (!isRepackSelected || totalMovedBags <= 0) {
    return { isRepackingSelected: false, hamaliGenerationMode: null, repackHamaliBags: 0, repackHamaliRate: 0, repackHamaliCharge: 0 };
  }

  // Calculate actual bags handled
  const actualRepackedBags =
    repackedBagCount != null && repackedBagCount > 0
      ? repackedBagCount
      : typeof repackedSmallBags === 'number' && typeof repackedBigBags === 'number'
        ? repackedSmallBags + repackedBigBags
        : totalMovedBags;

  if (actualRepackedBags <= 0) {
    return { isRepackingSelected: Boolean(isRepackSelected), hamaliGenerationMode: hamaliGenerationMode ?? 'GENERATE', repackHamaliBags: 0, repackHamaliRate: 0, repackHamaliCharge: 0 };
  }

  const commodity = await CommodityModel.findOne({ id: commodityId }, null, { session }).lean().exec();
  const rate = resolveCommodityHamaliRate(commodity, targetHamaliRate);
  const effectiveMode = hamaliGenerationMode ?? 'GENERATE';
  const summary = calculateRepackHamaliSummary({
    isRepackSelected: true,
    bagType: 'S/B',
    smallBags: actualRepackedBags,
    bigBags: 0,
    hamaliRate: rate,
  });

  return {
    isRepackingSelected: summary.isRepackSelected,
    hamaliGenerationMode: effectiveMode,
    repackHamaliBags: summary.totalBags,
    repackHamaliRate: summary.hamaliRate,
    repackHamaliCharge: effectiveMode === 'DEFER' ? 0 : summary.hamaliCharge,
  };
}

/** Generates Cash Memo / RentPayment ONLY when payment is explicitly supplied for Repacking bill. */
export async function createMergeRepackHamaliPayment(params: {
  facilityId: string;
  targetGrn: { id: string; grnNumber: string; customerId?: string; customerName: string };
  moveDate: Date;
  repackHamali: RepackHamaliResolution;
  deliveryId?: string | null;
  challanNumber?: string | null;
  paymentMode?: string | null;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<RentPayment | undefined> {
  const { facilityId, targetGrn, moveDate, repackHamali, deliveryId, challanNumber, paymentMode, userId, session } = params;
  if (!repackHamali.isRepackingSelected || repackHamali.repackHamaliCharge <= 0) {
    return undefined;
  }
  const receiptNumber = await counterService.generateRentReceiptNumber(facilityId, moveDate, session);
  const payDoc = await rentRepository.createPayment({
    id: `rent-pay-${randomUUID()}`,
    facilityId,
    grnId: targetGrn.id,
    grnNumber: targetGrn.grnNumber,
    customerId: targetGrn.customerId,
    customerName: targetGrn.customerName,
    deliveryId: deliveryId ?? null,
    challanNumber: challanNumber ?? null,
    receiptNumber,
    amountPaid: repackHamali.repackHamaliCharge,
    paymentMode: (paymentMode ?? 'Cash') as 'Cash' | 'UPI',
    paymentDate: moveDate,
    notes: `Repacking (${repackHamali.repackHamaliBags} bags @ ₹${repackHamali.repackHamaliRate}/bag)`,
    createdBy: userId,
  }, session);
  return toPaymentEntity(payDoc);
}
