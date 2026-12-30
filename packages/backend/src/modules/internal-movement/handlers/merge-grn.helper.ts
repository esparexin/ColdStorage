import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { resolveTargetOldBagsBill } from '../target-prior-stock-bill.helper.js';
import { rentRepository, toPaymentEntity } from '../../rent/rent.repository.js';
import { resolveMovementObligation } from './resolve-movement-obligation.js';
import { computeRentBalance, type RentBalance } from '../../common/rent-balance.js';
import { counterService } from '../../common/counter.service.js';
import {
  resolveEffectiveGrnRentType, canCalculateAuthoritativeRent, isHybridBagCategory, seasonYearForInwardDate,
  type BagType, type PaymentMode, type PeriodRatesByKey, type RentPayment, type RentType, type YearlyHybridRates,
} from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';
export interface MergeSourceGrn {
  id: string; grnNumber: string; inwardReceiptNumber: string; date: Date; customerId?: string; customerName: string;
  chamber: string; commodityId: string; commodityName?: string | null; bagType: BagType; rentType: RentType; rentAmount: number;
  bags: number; closingBags?: number | null; smallBags: number; bigBags: number; bagPrice?: number | null;
  smallBagPrice?: number | null; bigBagPrice?: number | null; remarks?: string | null;
  hamaliRate?: number | null; hamaliAmount?: number | null; activeHamaliRate?: number | null;
  isCompositionVerified?: boolean | null; status?: string; loanStatus?: string | null;
  completedRentThrough?: Date | null;
}

export interface SourceRentResolution {
  effectiveRentAmount: number; totalPaid: number; sourceTotalDue: number; rentBal: RentBalance;
  isSameSeason: boolean; isPendingVerification: boolean; verificationReason?: string | null;
  paidAmount: number;
  incrementalBillAmount?: number;
  hybridSource?: boolean;
  yearlyHybridRates?: YearlyHybridRates;
  periodRatesByKey?: PeriodRatesByKey;
  billedSmallRate?: number;
  billedBigRate?: number;
  bagPrice?: number;
  seasonalBagPrice?: number;
  monthlyBagPrice?: number;
}

export interface ResolveSourceRentParams {
  facilityId: string; sourceGrn: MergeSourceGrn; targetGrnDate: Date; movementDate: Date; targetGrnNumber?: string;
  sourcePaymentAmount?: number | null; session: mongoose.ClientSession;
  sourceBagType?: BagType | null; sourceBagCategory?: string | null; sourceQuantity?: number | null;
  sourceBagPrice?: number | null; sourceSeasonalBagPrice?: number | null; sourceMonthlyBagPrice?: number | null;
  yearlyHybridRates?: YearlyHybridRates;
  confirmedSmallBags?: number | null; confirmedBigBags?: number | null; isSingleSource?: boolean; isRepackSelected?: boolean;
}

export async function resolveSourceRentObligation(
  params: ResolveSourceRentParams,
): Promise<SourceRentResolution> {
  const { facilityId, sourceGrn, targetGrnDate, movementDate, sourcePaymentAmount, session } = params;

  const targetSeason = seasonYearForInwardDate(targetGrnDate);
  const sourceSeason = seasonYearForInwardDate(sourceGrn.date);
  const isSameSeason = sourceSeason === targetSeason;
  const isHybrid = isHybridBagCategory(sourceGrn.bagType) || params.sourceBagType === 'Hybrid' || isHybridBagCategory(params.sourceBagCategory);

  const commodity = await CommodityModel.findOne({ id: sourceGrn.commodityId }, null, { session }).lean().exec();
  const resolvedHamaliRate = resolveEffectiveHamaliRate(sourceGrn.activeHamaliRate ?? sourceGrn.hamaliRate, commodity);
  const effectiveSourceRentType = resolveEffectiveGrnRentType({ rentType: sourceGrn.rentType, inwardDate: sourceGrn.date, asOfDate: movementDate });
  const effectiveRentAmount = sourceGrn.rentAmount;
  const total = sourceGrn.closingBags ?? sourceGrn.bags;
  const bill = await resolveTargetOldBagsBill({
    facilityId, targetGrn: sourceGrn, mergingSource: true, effectiveTargetRentType: effectiveSourceRentType,
    effectiveBagType: isHybrid ? 'Hybrid' : 'S/B', isTargetHybrid: isHybrid, confirmedTotalBags: total,
    snapshotSmallBags: isHybrid ? total : params.confirmedSmallBags ?? sourceGrn.smallBags,
    snapshotBigBags: isHybrid ? 0 : params.confirmedBigBags ?? sourceGrn.bigBags,
    effectiveTargetHamaliRate: resolvedHamaliRate, moveDate: movementDate, session, storageOnly: true,
    input: { targetBagPrice: params.sourceBagPrice, targetSeasonalBagPrice: params.sourceSeasonalBagPrice, targetMonthlyBagPrice: params.sourceMonthlyBagPrice, yearlyHybridRates: params.yearlyHybridRates },
  });
  const incrementalBillAmount = bill?.amount ?? 0;
  const existingPayments = await rentRepository.findPaymentsByGrnId(facilityId, sourceGrn.id, session);
  let totalPaid = existingPayments.reduce((sum, p) => sum + p.amountPaid, 0);
  // Bag composition verification guard:
  // If no existing billed rent and no payments exist, check if bag quantities are verified.
  // Never assume or fabricate an estimated historical bill when small/big counts are unverified.
  const canCalc = canCalculateAuthoritativeRent({
    bagType: sourceGrn.bagType, bags: sourceGrn.bags, smallBags: sourceGrn.smallBags, bigBags: sourceGrn.bigBags,
    bagPrice: sourceGrn.bagPrice, smallBagPrice: sourceGrn.smallBagPrice, bigBagPrice: sourceGrn.bigBagPrice,
  });

  const isCompositionUnverified = effectiveRentAmount === 0 && totalPaid === 0 && !canCalc.canCalculate;
  const isPendingVerification = isCompositionUnverified && incrementalBillAmount === 0;
  const sourceTotalDue = incrementalBillAmount + await resolveMovementObligation(
    facilityId,
    {
      id: sourceGrn.id, rentAmount: effectiveRentAmount, rentType: effectiveSourceRentType,
      hamaliShare: effectiveRentAmount > 0 ? sourceGrn.hamaliAmount ?? 0 : 0, remainingBags: sourceGrn.closingBags ?? sourceGrn.bags, totalBags: sourceGrn.bags,
    },
    session,
  );

  const remainingSourceBalance = Math.max(0, Number((sourceTotalDue - totalPaid).toFixed(2)));
  let paidAmount = 0;
  // Compute planned payment; persisted after closing the source lot so deliveryId/challanNumber link to del-mrg-.
  if (sourcePaymentAmount != null && sourcePaymentAmount > 0) {
    if (params.isSingleSource && !params.isRepackSelected && sourcePaymentAmount > remainingSourceBalance) {
      throw new Error(
        `Requested payment ₹${sourcePaymentAmount} exceeds remaining rent balance of ₹${remainingSourceBalance} for source GRN '${sourceGrn.grnNumber}'`,
      );
    }
    const payThisSource = Math.min(sourcePaymentAmount, remainingSourceBalance, incrementalBillAmount);
    if (payThisSource > 0) {
      totalPaid += payThisSource;
      paidAmount = payThisSource;
    }
  }

  const rentBal = computeRentBalance(sourceTotalDue, totalPaid, { isPendingVerification });

  const verificationReason = isPendingVerification
    ? !canCalc.canCalculate
      ? canCalc.reason
      : 'Legacy GRN has no stored Hamali rate snapshot; historical rate requires verification'
    : null;

  return {
    effectiveRentAmount: Math.max(sourceTotalDue, totalPaid),
    totalPaid,
    sourceTotalDue,
    rentBal,
    isSameSeason,
    isPendingVerification,
    verificationReason,
    paidAmount,
    incrementalBillAmount, hybridSource: isHybrid,
    ...(bill?.yearlyHybridRates ? { yearlyHybridRates: bill.yearlyHybridRates } : {}),
    ...(bill?.periodRatesByKey ? { periodRatesByKey: bill.periodRatesByKey } : {}),
    ...(bill?.billedSmallRate != null ? { billedSmallRate: bill.billedSmallRate } : {}),
    ...(bill?.billedBigRate != null ? { billedBigRate: bill.billedBigRate } : {}),
    ...(bill?.bagPrice != null ? { bagPrice: bill.bagPrice } : {}),
    ...(bill?.seasonalBagPrice != null ? { seasonalBagPrice: bill.seasonalBagPrice } : {}),
    ...(bill?.monthlyBagPrice != null ? { monthlyBagPrice: bill.monthlyBagPrice } : {}),
  };
}

/** Inserts an immutable settlement Cash Memo linked to the source GRN's del-mrg- challan. */
export async function createSourceMergeSettlementPayment(params: {
  facilityId: string;
  sourceGrn: MergeSourceGrn;
  targetGrnNumber?: string;
  movementDate: Date;
  amountPaid: number;
  paymentMode?: PaymentMode | null;
  settlementBill?: { deliveryId: string; challanNumber: string } | null;
  userId: string;
  session: mongoose.ClientSession;
}): Promise<RentPayment | undefined> {
  if (params.amountPaid <= 0) return undefined;
  const receiptNumber = await counterService.generateRentReceiptNumber(params.facilityId, params.movementDate, params.session);
  const createdRecord = await rentRepository.createPayment({
    id: `rent-pay-${randomUUID()}`,
    facilityId: params.facilityId,
    grnId: params.sourceGrn.id,
    grnNumber: params.sourceGrn.grnNumber,
    customerId: params.sourceGrn.customerId,
    customerName: params.sourceGrn.customerName,
    deliveryId: params.settlementBill?.deliveryId ?? null,
    challanNumber: params.settlementBill?.challanNumber ?? null,
    receiptNumber,
    amountPaid: params.amountPaid,
    paymentMode: (params.paymentMode ?? 'Cash') as 'Cash' | 'UPI',
    paymentDate: params.movementDate,
    notes: `Pre-merge settlement: GRN ${params.sourceGrn.grnNumber}${params.targetGrnNumber ? ` (merged into ${params.targetGrnNumber})` : ''}`,
    createdBy: params.userId,
  }, params.session);
  return toPaymentEntity(createdRecord);
}

export {
  formatMergeSourceAuditNote,
  formatMergeSourceSummary,
  type FormatMergeSourceAuditNoteParams,
  type FormatMergeSourceSummaryParams,
} from './merge-grn-remarks.helper.js';

export {
  closeSourceGrnOnMerge,
  type CloseSourceGrnParams,
} from './merge-source-move.helper.js';
