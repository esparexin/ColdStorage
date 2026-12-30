import mongoose from 'mongoose';
import type { PeriodRatesByKey, RentPayment, RentType, TransferOwnershipInput, YearlyHybridRates } from '@cold-storage/contracts';
import {
  resolveEffectiveGrnRentType,
} from '@cold-storage/contracts';
import { computeRentBalance, type RentBalance } from '../../common/rent-balance.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { resolveTargetOldBagsBill } from '../target-prior-stock-bill.helper.js';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';
import { resolveMovementObligation } from './resolve-movement-obligation.js';
import { insertInternalMovementChallanBill, recordTransferSettlementPayment } from '../movement-challan.helper.js';

export interface CalculateTransferDuesParams {
  facilityId: string;
  grn: {
    id: string; grnNumber: string; date: Date; rentType: RentType; commodityId: string;
    bagType: string; smallBagPrice?: number | null; bigBagPrice?: number | null; bagPrice?: number | null;
    rentMonths?: number | null; bags: number; rentAmount?: number | null;
    hamaliRate?: number | null; hamaliAmount?: number | null; activeHamaliRate?: number | null;
  };
  bal: { total: number }; confSmall: number; confBig: number; isHybrid: boolean;
  isExplicitRepack?: boolean;
  movementDate: Date; input: TransferOwnershipInput; userId: string; session: mongoose.ClientSession;
}

export async function calculateTransferDues(params: CalculateTransferDuesParams): Promise<{
  effectiveObligation: number;
  transferHamaliShare: number;
  transferHamaliRate: number;
  transferCommodity: { name?: string; isHamaliApplicable?: boolean; hamaliRate?: number } | null;
  lockInwardHamaliRate?: number;
  lockInwardHamaliAmount?: number;
  totalDue: number;
  totalPaid: number;
  rentBal: RentBalance;
  incrementalBillAmount: number;
  isActiveSeasonalRepack: boolean;
  yearlyHybridRates?: YearlyHybridRates;
  periodRatesByKey?: PeriodRatesByKey;
}> {
  const { facilityId, grn, bal, confSmall, confBig, isHybrid, movementDate, input, session } = params;

  const [transferCommodity, existingPayments] = await Promise.all([
    CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec(),
    rentRepository.findPaymentsByGrnId(facilityId, grn.id, session),
  ]);
  const transferHamaliRate = resolveEffectiveHamaliRate(grn.activeHamaliRate ?? grn.hamaliRate, transferCommodity);
  const transferHamaliShare = isHybrid ? 0 : (grn.hamaliAmount ?? 0);
  const totalPaid = existingPayments.reduce((sum, p) => sum + p.amountPaid, 0);
  const effectiveOldRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate,
  });
  const bill = await resolveTargetOldBagsBill({
    facilityId, targetGrn: grn, effectiveTargetRentType: effectiveOldRentType,
    effectiveBagType: isHybrid ? 'Hybrid' : 'S/B', isTargetHybrid: isHybrid,
    confirmedTotalBags: bal.total, snapshotSmallBags: isHybrid ? bal.total : confSmall, snapshotBigBags: isHybrid ? 0 : confBig,
    effectiveTargetHamaliRate: transferHamaliRate, moveDate: movementDate, storageOnly: true, session,
    input: { targetBagPrice: input.sourceBagPrice, targetSeasonalBagPrice: input.sourceSeasonalBagPrice, targetMonthlyBagPrice: input.sourceMonthlyBagPrice, yearlyHybridRates: input.yearlyHybridRates },
  });
  const incrementalBillAmount = bill?.amount ?? 0;
  const effectiveObligation = grn.rentAmount ?? 0;
  const totalDue = incrementalBillAmount + await resolveMovementObligation(facilityId, {
    id: grn.id, rentAmount: effectiveObligation, rentType: grn.rentType, hamaliShare: transferHamaliShare,
  }, session);
  const rentBal = computeRentBalance(totalDue, totalPaid);
  return {
    effectiveObligation,
    transferHamaliShare: 0,
    transferHamaliRate,
    transferCommodity,
    totalDue,
    totalPaid,
    rentBal,
    incrementalBillAmount,
    isActiveSeasonalRepack: false,
    ...(bill?.yearlyHybridRates ? { yearlyHybridRates: bill.yearlyHybridRates } : {}),
    ...(bill?.periodRatesByKey ? { periodRatesByKey: bill.periodRatesByKey } : {}),
  };
}

export interface SettleTransferRentParams {
  facilityId: string; movementId?: string; grnId: string; grnNumber: string;
  sourceCustomerId: string; sourceCustomerName: string;
  newCustomerId: string; newCustomerName: string;
  commodityId: string; commodityName?: string; chamber: string; resultingBagType: string;
  confSmall: number; confBig: number; movementDate: Date;
  totalDue: number; totalPaid: number; rentBal: RentBalance;
  incrementalBillAmount?: number; yearlyHybridRates?: YearlyHybridRates; periodRatesByKey?: PeriodRatesByKey;
  skipZeroChallan?: boolean;
  input: TransferOwnershipInput; userId: string; session: mongoose.ClientSession;
}

export async function settleTransferRent(params: SettleTransferRentParams): Promise<{
  paymentRecord: RentPayment | undefined;
  effectiveRentBal: RentBalance;
  settlementChallanNumber?: string | null;
}> {
  const {
    facilityId, grnId, grnNumber, sourceCustomerId, sourceCustomerName, newCustomerId, newCustomerName,
    commodityId, commodityName, chamber, resultingBagType, confSmall, confBig, movementDate,
    totalDue, totalPaid, rentBal, incrementalBillAmount, skipZeroChallan = false, input, userId, session,
  } = params;

  let effectiveRentBal = rentBal;
  let paymentRecord: RentPayment | undefined;
  let settlementChallanNumber: string | null = null;
  const billCharge = incrementalBillAmount ?? rentBal.remainingBalance;

  if (input.paymentDecision === 'SETTLE_NOW' && (input.settlementDetails?.amountPaid ?? 0) > billCharge) {
    throw new Error('Payment exceeds the completed rent bill');
  }
  if (billCharge > 0 || !skipZeroChallan) {
    const isPayLater = input.paymentDecision === 'AGREED_PENDING' || !input.paymentDecision;
    const billedCustomerId = isPayLater ? newCustomerId : sourceCustomerId;
    const billedCustomerName = isPayLater ? newCustomerName : sourceCustomerName;
    const roleLabel = isPayLater ? `Transferee: ${newCustomerName}` : `Transferor: ${sourceCustomerName}`;
    const remarks = `Ownership Transfer Settlement (Assigned to ${roleLabel}) for GRN ${grnNumber}`;

    const { deliveryId, challanNumber } = await insertInternalMovementChallanBill({
      idPrefix: 'del-trf', movementId: params.movementId, facilityId, grnId, grnNumber,
      customerId: billedCustomerId, customerName: billedCustomerName,
      commodityId, commodityName: commodityName || 'Commodity', chamber: chamber || 'N/A',
      bagType: resultingBagType, smallBags: confSmall, bigBags: confBig, marks: null,
      rentCharge: billCharge, billScope: 'PRIOR_STOCK', billedNetRentAmount: billCharge, billedHamaliAmount: 0,
      ...(params.yearlyHybridRates ? { yearlyHybridRates: params.yearlyHybridRates } : {}),
      ...(params.periodRatesByKey ? { periodRatesByKey: params.periodRatesByKey } : {}),
      remarks, date: movementDate, userId, session,
    });
    settlementChallanNumber = challanNumber;

    if (
      rentBal.remainingBalance > 0 &&
      input.paymentDecision === 'SETTLE_NOW' &&
      input.settlementDetails &&
      input.settlementDetails.amountPaid > 0
    ) {
      ({ paymentRecord, effectiveRentBal } = await recordTransferSettlementPayment({
        facilityId, grnId, grnNumber, billedCustomerId, billedCustomerName, newCustomerName,
        deliveryId: billCharge > 0 ? deliveryId : undefined,
        challanNumber: billCharge > 0 ? challanNumber : undefined,
        amountPaid: input.settlementDetails.amountPaid,
        paymentMode: input.settlementDetails.paymentMode, paymentNotes: input.settlementDetails.paymentNotes,
        movementDate, totalDue, totalPaid, remainingBalance: rentBal.remainingBalance, userId, session,
      }));
    }
  }

  return { paymentRecord, effectiveRentBal, settlementChallanNumber };
}
