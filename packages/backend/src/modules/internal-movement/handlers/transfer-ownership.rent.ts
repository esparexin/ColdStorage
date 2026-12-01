import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import type { RentPayment, RentType, TransferOwnershipInput } from '@cold-storage/contracts';
import { toExcludedPeriodKeys } from '@cold-storage/contracts';
import { counterService } from '../../common/counter.service.js';
import { computeRentBalance, type RentBalance } from '../../common/rent-balance.js';
import { rentRepository } from '../../rent/rent.repository.js';
import { rentExtensionRepository } from '../../rent/rent-extension.repository.js';
import { toPaymentEntity } from '../../rent/handlers/record-payment.handler.js';
import { computeExpectedDeliveryRent } from '../../delivery/handlers/delivery-rent.helper.js';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { DeliveryChallanModel } from '../../../database/models/delivery-challan.model.js';
import { computeFirstSeasonHamali } from '../../common/hamali-resolution.js';
import { resolveMovementObligation } from './resolve-movement-obligation.js';

export interface CalculateTransferDuesParams {
  facilityId: string;
  grn: {
    id: string;
    grnNumber: string;
    date: Date;
    rentType: RentType;
    commodityId: string;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
    bagPrice?: number | null;
    bags: number;
    rentAmount?: number | null;
    hamaliRate?: number | null;
    hamaliAmount?: number | null;
  };
  bal: { total: number };
  confSmall: number;
  confBig: number;
  isHybrid: boolean;
  movementDate: Date;
  input: TransferOwnershipInput;
  session: mongoose.ClientSession;
}

export async function calculateTransferDues(params: CalculateTransferDuesParams): Promise<{
  effectiveObligation: number;
  transferHamaliShare: number;
  transferCommodity: { isHamaliApplicable?: boolean; hamaliRate?: number } | null;
  totalDue: number;
  totalPaid: number;
  rentBal: RentBalance;
}> {
  const { facilityId, grn, bal, confSmall, confBig, isHybrid, movementDate, input, session } = params;

  const transferExtensions = await rentExtensionRepository.findExtensionsByGrn(facilityId, grn.id, session);
  const billedKeys = toExcludedPeriodKeys(transferExtensions);

  const { expectedRentCharge } = await computeExpectedDeliveryRent({
    grn: {
      id: grn.id, grnNumber: grn.grnNumber, date: grn.date, rentType: grn.rentType, commodityId: grn.commodityId,
      smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice,
    },
    withdrawal: { smallBags: confSmall, bigBags: confBig }, quantity: isHybrid ? (input.sourceQuantity ?? bal.total) : undefined,
    deliveryDate: movementDate, session, excludePeriodKeys: billedKeys,
    bagCategory: input.sourceBagCategory, bagPrice: input.sourceBagPrice, seasonalBagPrice: input.sourceSeasonalBagPrice, monthlyBagPrice: input.sourceMonthlyBagPrice,
    isRatesInclusiveOfHamali: false,
  });

  const storedRent = grn.rentAmount ?? 0;
  let effectiveObligation = storedRent > 0 ? Math.max(storedRent, expectedRentCharge) : expectedRentCharge;

  const transferCommodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
  const transferHamaliShare = computeFirstSeasonHamali(grn.bags, transferCommodity, transferExtensions, grn.hamaliRate, grn.hamaliAmount);

  const existingPayments = await rentRepository.findPaymentsByGrnId(facilityId, grn.id, session);
  const totalPaid = existingPayments.reduce((sum, p) => sum + p.amountPaid, 0);
  if (totalPaid > effectiveObligation + transferHamaliShare) {
    effectiveObligation = Math.max(0, totalPaid - transferHamaliShare);
  }

  const totalDue = await resolveMovementObligation(
    facilityId,
    {
      id: grn.id,
      rentAmount: effectiveObligation,
      rentType: grn.rentType,
      hamaliShare: transferHamaliShare,
      remainingBags: bal.total,
      totalBags: grn.bags,
    },
    session,
  );
  const rentBal = computeRentBalance(totalDue, totalPaid);

  return { effectiveObligation, transferHamaliShare, transferCommodity, totalDue, totalPaid, rentBal };
}

export interface SettleTransferRentParams {
  facilityId: string;
  grnId: string;
  grnNumber: string;
  sourceCustomerId: string;
  sourceCustomerName: string;
  newCustomerId: string;
  newCustomerName: string;
  commodityId: string;
  commodityName?: string;
  chamber: string;
  resultingBagType: string;
  confSmall: number;
  confBig: number;
  movementDate: Date;
  totalDue: number;
  totalPaid: number;
  rentBal: RentBalance;
  effectiveObligation?: number;
  transferHamaliShare?: number;
  input: TransferOwnershipInput;
  userId: string;
  session: mongoose.ClientSession;
}

export async function settleTransferRent(params: SettleTransferRentParams): Promise<{
  paymentRecord: RentPayment | undefined;
  effectiveRentBal: RentBalance;
  settlementChallanNumber?: string | null;
}> {
  const {
    facilityId,
    grnId,
    grnNumber,
    sourceCustomerId,
    sourceCustomerName,
    newCustomerId,
    newCustomerName,
    commodityId,
    commodityName,
    chamber,
    resultingBagType,
    confSmall,
    confBig,
    movementDate,
    totalDue,
    totalPaid,
    rentBal,
    effectiveObligation,
    transferHamaliShare,
    input,
    userId,
    session,
  } = params;

  let effectiveRentBal = rentBal;
  let paymentRecord: RentPayment | undefined;
  let settlementChallanNumber: string | null = null;

  if (rentBal.remainingBalance > 0) {
    const isPayLater = input.paymentDecision === 'AGREED_PENDING' || !input.paymentDecision;
    const billedCustomerId = isPayLater ? newCustomerId : sourceCustomerId;
    const billedCustomerName = isPayLater ? newCustomerName : sourceCustomerName;
    const roleLabel = isPayLater ? `Transferee: ${newCustomerName}` : `Transferor: ${sourceCustomerName}`;
    const remarks = `Ownership Transfer Settlement (Assigned to ${roleLabel}) for GRN ${grnNumber}`;

    const challanNumber = await counterService.generateDeliveryChallanNumber(
      facilityId,
      movementDate,
      session,
    );
    const deliveryId = `del-trf-${randomUUID()}`;
    settlementChallanNumber = challanNumber;

    await DeliveryChallanModel.create(
      [
        {
          id: deliveryId,
          facilityId,
          challanNumber,
          date: movementDate,
          grnId,
          grnNumber,
          customerId: billedCustomerId,
          customerName: billedCustomerName,
          commodityId,
          commodityName: commodityName || 'Commodity',
          chamber: chamber || 'N/A',
          bagType: resultingBagType,
          smallBags: confSmall,
          bigBags: confBig,
          marks: null,
          gpNumber: null,
          rentCharge: effectiveObligation !== undefined ? Math.min(rentBal.remainingBalance, effectiveObligation + (transferHamaliShare ?? 0)) : rentBal.remainingBalance,
          status: 'ISSUED',
          issuedBy: userId,
          remarks,
        },
      ],
      { session, ordered: true },
    );

    if (
      input.paymentDecision === 'SETTLE_NOW' &&
      input.settlementDetails &&
      input.settlementDetails.amountPaid > 0
    ) {
      const { amountPaid, paymentMode, paymentNotes } = input.settlementDetails;
      if (amountPaid > rentBal.remainingBalance) {
        throw new Error(
          `Requested settlement ₹${amountPaid} exceeds remaining rent balance of ₹${rentBal.remainingBalance}`,
        );
      }

      const receiptNumber = await counterService.generateRentReceiptNumber(
        facilityId,
        movementDate,
        session,
      );
      const paymentDoc = await rentRepository.createPayment(
        {
          id: `rp-${randomUUID()}`,
          facilityId,
          grnId,
          grnNumber,
          customerId: billedCustomerId,
          customerName: billedCustomerName,
          deliveryId,
          challanNumber,
          receiptNumber,
          amountPaid,
          paymentMode,
          paymentDate: movementDate,
          notes: paymentNotes?.trim() || `Settled upon ownership transfer to ${newCustomerName}`,
          createdBy: userId,
        },
        session,
      );
      paymentRecord = toPaymentEntity(paymentDoc);

      const updatedTotalPaid = totalPaid + amountPaid;
      effectiveRentBal = computeRentBalance(totalDue, updatedTotalPaid);
    }
  }

  return { paymentRecord, effectiveRentBal, settlementChallanNumber };
}
