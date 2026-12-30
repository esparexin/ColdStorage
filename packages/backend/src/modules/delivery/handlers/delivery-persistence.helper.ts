import { resolveActiveStorageRent } from '../../internal-movement/movement-historical-rent.helper.js';
import { randomUUID } from 'node:crypto';
import type mongoose from 'mongoose';
import {
  activeStorageStart, isHybridBagCategory, resolveHybridAgreement, resolveHybridPeriodRatesByKey,
  resolveOutwardHybridAgreement, resolveRepackedLockedPeriodKeys, shouldEvaluateSeasonalBreakdown,
  type BagType, type RentType, type CreateDeliveryInput, type DeliveryChallan,
} from '@cold-storage/contracts';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../../database/models/grn.model.js';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { auditService } from '../../audit/audit.service.js';
import type { LedgerBalance } from '../../inventory/ledger-balance.js';
import { formatOutwardDeliveryTxNote } from './delivery-note.helper.js';
import type { resolveFirstSeasonOutwardShare } from './delivery-hamali.helper.js';
import { recordDeliveryInlinePayment, resolveEffectiveDeliveryObligation } from './delivery-payment.helper.js';
import { resolveSafeLedgerDrawdown } from './delivery-validation.helper.js';

export interface PersistOutwardChallanParams {
  facilityId: string;
  grn: {
    id: string;
    grnNumber: string;
    customerId: string;
    customerName: string;
    commodityId: string;
    commodityName: string;
    chamber: string;
    bagType: string;
    bags: number;
    rentType: string;
    date: Date;
    rentAmount?: number | null;
    completedRentThrough?: Date | null; activeNetRent?: number | null; activeHamaliRate?: number | null;
    smallBagPrice?: number | null; bigBagPrice?: number | null; bagPrice?: number | null;
    hamaliRate?: number | null;
    hamaliAmount?: number | null;
    marks?: string | null;
  };
  input: CreateDeliveryInput;
  deliveryDate: Date;
  challanNumber: string;
  deliveryId: string;
  gpNumber: string | null;
  deliveryRentCharge: number;
  outwardSnapshot: Awaited<ReturnType<typeof resolveFirstSeasonOutwardShare>>['outwardSnapshot'];
  isHybrid: boolean;
  finalSmall: number;
  finalBig: number;
  withdrawnTotal: number;
  available: LedgerBalance;
  hasUnclassifiedGenesis?: boolean;
  rentBalanceTotalPaid: number;
  idemKey?: string | null;
  userId: string;
  session: mongoose.ClientSession;
}

export async function persistOutwardChallanAndLedger(
  params: PersistOutwardChallanParams,
): Promise<DeliveryChallanDoc> {
  const {
    facilityId, grn, input, deliveryDate, challanNumber, deliveryId, gpNumber,
    deliveryRentCharge, isHybrid, finalSmall, finalBig, withdrawnTotal,
    available, hasUnclassifiedGenesis, rentBalanceTotalPaid, idemKey, userId, session,
  } = params;

  const marks = input.marks?.trim() || grn.marks || null;
  const { outwardSnapshot } = params;
  const section = input.unclassifiedDispatch ?? input.confirmedDispatch;
  const basePrices = isHybrid && isHybridBagCategory(grn.bagType)
    ? resolveHybridAgreement({ ...grn, date: grn.date, rentType: grn.rentType }) : null;
  const prices = {
    bagPrice: section?.bagPrice ?? input.bagPrice ?? basePrices?.flatRate ?? undefined,
    seasonalBagPrice: section?.seasonalBagPrice ?? input.seasonalBagPrice ?? basePrices?.seasonalRate ?? undefined,
    monthlyBagPrice: section?.monthlyBagPrice ?? input.monthlyBagPrice ?? basePrices?.monthlyRate ?? undefined,
  };
  const effYearly = section?.yearlyHybridRates ?? input.yearlyHybridRates;
  const yrKeys = effYearly && Object.keys(effYearly).length > 0 ? effYearly : undefined;
  const agr = isHybrid ? resolveOutwardHybridAgreement({ ...grn, date: grn.date }, prices) : null;
  const sRate = agr ? (agr.seasonalRate ?? agr.flatRate ?? 0) : 0;
  const mRate = agr ? (agr.monthlyRate ?? agr.flatRate ?? 0) : 0;
  const isSeasonalEval = shouldEvaluateSeasonalBreakdown({
    rentType: grn.rentType as RentType, inwardDate: grn.date, deliveryDate,
  });
  const settled = (outwardSnapshot.billedHamaliAmount ?? 0) === 0 && !outwardSnapshot.billedHamaliRate;
  const hRate = grn.activeHamaliRate ?? grn.hamaliRate ?? outwardSnapshot.billedHamaliRate ?? 0;
  const periodRatesByKey = isHybrid && isSeasonalEval && (sRate > 0 || mRate > 0)
    ? resolveHybridPeriodRatesByKey({
      inwardDate: activeStorageStart({ date: grn.date, completedRentThrough: grn.completedRentThrough, rentType: grn.rentType as RentType }),
      operationalDate: deliveryDate, rentType: grn.rentType as RentType,
      baseSeasonalRate: sRate, baseMonthlyRate: mRate, yearlyHybridRates: yrKeys,
      lockedPeriodKeys: resolveRepackedLockedPeriodKeys(grn), hamaliRate: hRate, hamaliAlreadySettled: settled,
    }) : undefined;
  const challanDocs = await DeliveryChallanModel.create(
    [
      {
        id: deliveryId, facilityId, challanNumber, date: deliveryDate,
        grnId: grn.id, grnNumber: grn.grnNumber, customerId: grn.customerId, customerName: grn.customerName,
        commodityId: grn.commodityId, commodityName: grn.commodityName, chamber: grn.chamber,
        bagType: isHybrid ? 'Hybrid' : (input.bagType ?? grn.bagType ?? 'S/B'), bagCategory: input.bagCategory || null, bagPrice: prices.bagPrice ?? null,
        seasonalBagPrice: prices.seasonalBagPrice ?? null, monthlyBagPrice: prices.monthlyBagPrice ?? null,
        ...(yrKeys ? { yearlyHybridRates: yrKeys } : {}),
        ...(periodRatesByKey ? { periodRatesByKey } : {}),
        smallBags: finalSmall, bigBags: finalBig, marks, gpNumber,
        vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || null, driverName: input.driverName?.trim() || null,
        weight: input.weight ?? null, remarks: input.remarks?.trim() || null,
        rentCharge: deliveryRentCharge, status: 'ISSUED', issuedBy: userId,
        idempotencyKey: idemKey ?? null,
        unclassifiedDispatch: input.unclassifiedDispatch ?? null,
        confirmedDispatch: input.confirmedDispatch ?? null,
        ...outwardSnapshot,
      },
    ],
    { session, ordered: true },
  );

  const dispatchSection = input.unclassifiedDispatch ? 'unclassified' : input.confirmedDispatch ? 'confirmed' : undefined;
  const { smallQuantity: txSmall, bigQuantity: txBig, hybridQuantity: txHybrid, unclassifiedQuantity: txUnclassified } = resolveSafeLedgerDrawdown(
    isHybrid, grn.bagType, finalSmall, finalBig, available, hasUnclassifiedGenesis, withdrawnTotal, dispatchSection,
  );
  const outwardNote = formatOutwardDeliveryTxNote({
    withdrawnTotal, finalSmall, finalBig, isHybrid, challanNumber, customRemarks: input.remarks,
  });

  await InventoryTransactionModel.create(
    [
      {
        id: `tx-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
        chamber: grn.chamber, commodityId: grn.commodityId,
        bagType: isHybrid ? 'Hybrid' : (input.bagType ?? grn.bagType ?? 'S/B'),
        transactionType: 'OUTWARD_DELIVERY' as const,
        smallQuantity: txSmall, bigQuantity: txBig, hybridQuantity: txHybrid, unclassifiedQuantity: txUnclassified,
        referenceType: 'DELIVERY' as const, referenceId: deliveryId,
        notes: outwardNote, createdBy: userId, createdAt: deliveryDate,
      },
    ],
    { session, ordered: true },
  );

  const effectiveObligation = await resolveEffectiveDeliveryObligation(facilityId, grn, session);
  const remainingLiability = Math.max(0, Number((effectiveObligation - rentBalanceTotalPaid).toFixed(2)));
  const { paidAmount } = await recordDeliveryInlinePayment({
    facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
    customerId: grn.customerId, customerName: grn.customerName,
    deliveryId, challanNumber, gpNumber, deliveryDate,
    paymentAmount: input.paymentAmount, paymentMode: input.paymentMode, paymentReference: input.paymentReference,
    remainingLiability, userId, session,
  });

  const closingTotal = available.total - withdrawnTotal;
  const totalPaidAfterDelivery = rentBalanceTotalPaid + paidAmount;
  const effectiveRemaining = Math.max(0, Number((effectiveObligation - totalPaidAfterDelivery).toFixed(2)));

  // Closure invariant: A GRN transitions to CLOSED when remaining stock reaches 0 and liabilities are settled.
  // If stock reaches 0 but liabilities remain, the GRN document stays OPEN under Pending Payment until settled.
  if (grn.activeNetRent != null || grn.completedRentThrough != null) {
    const activeNetRent = await resolveActiveStorageRent(grn, deliveryDate, {
      rentType: grn.rentType as RentType, resultingBagType: grn.bagType as BagType, storageOnly: true,
      newTotalBags: closingTotal, newSmallBags: available.smallBags - txSmall, newBigBags: available.bigBags - txBig,
      bagPrice: grn.bagPrice, smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice,
      hamaliRate: grn.activeHamaliRate ?? grn.hamaliRate,
    }, session);
    await GrnModel.updateOne({ facilityId, id: grn.id }, { $set: { activeNetRent } }, { session });
  }
  if (closingTotal === 0 && effectiveRemaining === 0) {
    await GrnModel.updateOne({ id: grn.id }, { $set: { status: 'CLOSED' } }, { session });
  }

  return challanDocs[0];
}

export async function logDeliveryIssuedAudit(
  facilityId: string,
  delivery: DeliveryChallan,
  userId: string,
): Promise<void> {
  await auditService.log({
    eventType: 'DELIVERY_ISSUED', severity: 'INFO', userId, facilityId, resource: 'delivery', resourceId: delivery.id,
    details: {
      activityDate: delivery.date instanceof Date ? delivery.date.toISOString().split('T')[0] : String(delivery.date).split('T')[0],
      challanNumber: delivery.challanNumber, grnId: delivery.grnId, grnNumber: delivery.grnNumber,
      customerId: delivery.customerId, customerName: delivery.customerName,
      bagType: delivery.bagType, bagCategory: delivery.bagCategory,
      totalBags: delivery.totalBags, smallBags: delivery.smallBags, bigBags: delivery.bigBags,
      rentCharge: delivery.rentCharge,
    },
  });
}
