import mongoose from 'mongoose';
import { prepareHybridMovement } from '../hybrid-movement.helper.js';
import { totalRentDue } from '@cold-storage/contracts';
import type { RentPayment, RentType, TransferOwnershipInput } from '@cold-storage/contracts';
import {
  resolveEffectiveGrnRentType,
  resolveUncompletedPeriodKeys,
  seasonYearForInwardDate,
  toExcludedPeriodKeys,
} from '@cold-storage/contracts';
import { computeRentBalance, type RentBalance } from '../../common/rent-balance.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { rentExtensionRepository } from '../../rent/rent-extension.repository.js';
import { computeMovementHistoricalNetRent } from '../movement-historical-rent.helper.js';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { computeFirstSeasonHamali, resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';
import { resolveMovementObligation } from './resolve-movement-obligation.js';
import { finalizeTransferCompletedExtensions } from './transfer-ownership.helper.js';
import { insertInternalMovementChallanBill, recordTransferSettlementPayment, resolveUnbilledSettlementDelta } from '../movement-challan.helper.js';

export interface CalculateTransferDuesParams {
  facilityId: string;
  grn: {
    id: string; grnNumber: string; date: Date; rentType: RentType; commodityId: string;
    bagType: string; smallBagPrice?: number | null; bigBagPrice?: number | null; bagPrice?: number | null;
    rentMonths?: number | null; bags: number; rentAmount?: number | null;
    hamaliRate?: number | null; hamaliAmount?: number | null;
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
  manual?: { completedRentThrough?: Date };
}> {
  const { facilityId, grn, bal, confSmall, confBig, isHybrid, isExplicitRepack = false, movementDate, input, userId, session } = params;

  const [transferCommodity, transferExtensions, existingPayments] = await Promise.all([
    CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec(),
    rentExtensionRepository.findExtensionsByGrn(facilityId, grn.id, session),
    rentRepository.findPaymentsByGrnId(facilityId, grn.id, session),
  ]);
  const transferHamaliRate = resolveEffectiveHamaliRate(grn.hamaliRate, transferCommodity);
  const intakeSnapshot = computeFirstSeasonHamali(grn.bags, transferCommodity, grn.hamaliRate, grn.hamaliAmount);
  const totalPaid = existingPayments.reduce((sum, p) => sum + p.amountPaid, 0);
  const manual = await prepareHybridMovement(facilityId, grn, movementDate, bal.total, session);
  if (manual) {
    const issued = await resolveMovementObligation(facilityId, { id: grn.id, rentAmount: 0, rentType: grn.rentType }, session);
    const totalDue = totalRentDue(issued, [manual.bill.amount]);
    return { effectiveObligation: 0, transferHamaliShare: 0, transferHamaliRate, transferCommodity,
      totalDue, totalPaid, rentBal: computeRentBalance(totalDue, totalPaid), incrementalBillAmount: manual.bill.amount,
      isActiveSeasonalRepack: false, manual };
  }
  const effectiveOldRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate,
  });
  const isActiveSeasonalRepack = isExplicitRepack
    && effectiveOldRentType !== 'Monthly'
    && seasonYearForInwardDate(grn.date) >= seasonYearForInwardDate(movementDate);

  if (isActiveSeasonalRepack) {
    return {
      effectiveObligation: 0,
      transferHamaliShare: 0,
      transferHamaliRate,
      transferCommodity,
      totalDue: 0,
      totalPaid,
      rentBal: computeRentBalance(0, totalPaid),
      incrementalBillAmount: 0,
      isActiveSeasonalRepack: true,
    };
  }

  const billedKeys = toExcludedPeriodKeys(transferExtensions);
  const createdExtKeys = await finalizeTransferCompletedExtensions({
    facilityId, grn, confSmall, confBig, totalBags: bal.total, isHybrid,
    movementDate, billedKeys, input, existing: transferExtensions, userId, session,
  });
  const uncompletedKeys = resolveUncompletedPeriodKeys(grn.date, movementDate);
  const excludePeriodKeys = [...new Set([...billedKeys, ...uncompletedKeys, ...createdExtKeys])];

  const netExpected = await computeMovementHistoricalNetRent({
    grn: {
      id: grn.id, grnNumber: grn.grnNumber, date: grn.date, rentType: grn.rentType, commodityId: grn.commodityId,
      smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice, hamaliRate: transferHamaliRate,
    },
    withdrawal: { smallBags: confSmall, bigBags: confBig }, quantity: isHybrid ? (input.sourceQuantity ?? bal.total) : undefined,
    deliveryDate: movementDate, session, excludePeriodKeys,
    bagCategory: input.sourceBagCategory, bagPrice: input.sourceBagPrice, seasonalBagPrice: input.sourceSeasonalBagPrice, monthlyBagPrice: input.sourceMonthlyBagPrice,
    hamaliShare: intakeSnapshot,
  });
  const storedRent = grn.rentAmount ?? 0;
  const effectiveObligation = storedRent > 0 ? Math.max(storedRent, netExpected) : netExpected;


  const totalDue = await resolveMovementObligation(
    facilityId,
    {
      id: grn.id,
      rentAmount: effectiveObligation,
      rentType: grn.rentType,
      remainingBags: bal.total,
      totalBags: grn.bags,
    },
    session,
  );
  const rentBal = computeRentBalance(totalDue, totalPaid);
  const incrementalBillAmount = await resolveUnbilledSettlementDelta({ facilityId, grnId: grn.id, totalObligation: totalDue, session });
  const shouldLockHamali = grn.hamaliAmount == null && grn.bags > 0 && transferHamaliRate > 0;

  return {
    effectiveObligation,
    transferHamaliShare: 0,
    transferHamaliRate,
    transferCommodity,
    ...(shouldLockHamali ? { lockInwardHamaliRate: transferHamaliRate, lockInwardHamaliAmount: intakeSnapshot } : {}),
    totalDue,
    totalPaid,
    rentBal,
    incrementalBillAmount,
    isActiveSeasonalRepack: false,
  };
}

export interface SettleTransferRentParams {
  facilityId: string; grnId: string; grnNumber: string;
  sourceCustomerId: string; sourceCustomerName: string;
  newCustomerId: string; newCustomerName: string;
  commodityId: string; commodityName?: string; chamber: string; resultingBagType: string;
  confSmall: number; confBig: number; movementDate: Date;
  totalDue: number; totalPaid: number; rentBal: RentBalance;
  incrementalBillAmount?: number;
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

  if (billCharge > 0 || !skipZeroChallan) {
    const isPayLater = input.paymentDecision === 'AGREED_PENDING' || !input.paymentDecision;
    const billedCustomerId = isPayLater ? newCustomerId : sourceCustomerId;
    const billedCustomerName = isPayLater ? newCustomerName : sourceCustomerName;
    const roleLabel = isPayLater ? `Transferee: ${newCustomerName}` : `Transferor: ${sourceCustomerName}`;
    const remarks = `Ownership Transfer Settlement (Assigned to ${roleLabel}) for GRN ${grnNumber}`;

    const { deliveryId, challanNumber } = await insertInternalMovementChallanBill({
      idPrefix: 'del-trf', facilityId, grnId, grnNumber,
      customerId: billedCustomerId, customerName: billedCustomerName,
      commodityId, commodityName: commodityName || 'Commodity', chamber: chamber || 'N/A',
      bagType: resultingBagType, smallBags: confSmall, bigBags: confBig, marks: null,
      rentCharge: billCharge, remarks, date: movementDate, userId, session,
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
