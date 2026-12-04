import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import {
  deriveBagPrice,
  extensionSnapshotDate,
  isHybridBagCategory,
  resolveCompletedMergePeriods,
  resolveEffectiveGrnRentType,
  resolvePeriodEffectiveRate,
  seasonYearForInwardDate,
  type BagType,
  type ExtensionPeriod,
  type InternalMovementRecord,
  type TransferOwnershipInput,
} from '@cold-storage/contracts';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { InternalMovementModel } from '../../../database/models/internal-movement.model.js';
import { RentExtensionModel } from '../../../database/models/rent-extension.model.js';
import { commodityRateService } from '../../commodities/commodity-rate.service.js';
import type { RentBalance } from '../../common/rent-balance.js';
export {
  calculateTransferDues,
  type CalculateTransferDuesParams,
  settleTransferRent,
  type SettleTransferRentParams,
} from './transfer-ownership.rent.js';
export { buildTransferGrnUpdateFields, formatTransferAuditNote } from '../transfer-audit.helper.js';

export async function alignTransferLedger(params: {
  facilityId: string;
  grn: { id: string; grnNumber: string; chamber: string; commodityId: string; bagType: string };
  movementId: string;
  movementDate: Date;
  userId: string;
  bal: { smallBags: number; bigBags: number; total: number };
  confSmall: number;
  confBig: number;
  resultingBagType: string;
  destinationChamber?: string;
  session: mongoose.ClientSession;
}): Promise<void> {
  const { facilityId, grn, movementId, movementDate, userId, bal, confSmall, confBig, resultingBagType, destinationChamber, session } = params;
  const targetChamber = destinationChamber || grn.chamber;

  const isSourceHybrid = grn.bagType === 'Hybrid' || isHybridBagCategory(grn.bagType);
  const isTargetHybrid = resultingBagType === 'Hybrid' || isHybridBagCategory(resultingBagType);
  const outCompStr = isSourceHybrid
    ? `Hybrid -${bal.total}`
    : `Small -${bal.smallBags}, Big -${bal.bigBags}`;
  const inCompStr = isTargetHybrid
    ? `Hybrid -${confSmall + confBig}`
    : `Small -${confSmall}, Big -${confBig}`;

  await InventoryTransactionModel.create(
    [
      {
        id: `tx-out-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
        chamber: grn.chamber, commodityId: grn.commodityId, bagType: grn.bagType,
        transactionType: 'OUTWARD_DELIVERY', smallQuantity: bal.smallBags, bigQuantity: bal.bigBags,
        referenceType: 'DELIVERY', referenceId: movementId,
        notes: `Ownership Transfer Out (Lot ${grn.grnNumber}): ${bal.total} bags (${outCompStr})`,
        createdBy: userId, createdAt: movementDate,
      },
      {
        id: `tx-in-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
        chamber: targetChamber, commodityId: grn.commodityId, bagType: resultingBagType,
        transactionType: 'INWARD_PUTAWAY', smallQuantity: confSmall, bigQuantity: confBig,
        referenceType: 'PUT_AWAY', referenceId: movementId,
        notes: `Ownership Transfer In (Lot ${grn.grnNumber}): ${confSmall + confBig} bags (${inCompStr})`,
        createdBy: userId, createdAt: movementDate,
      },
    ],
    { session, ordered: true },
  );
}

export interface CreateTransferMovementParams {
  movementId: string; facilityId: string; input: TransferOwnershipInput;
  grn: { id: string; grnNumber: string; customerId: string; customerName: string };
  newCustomer: { id: string; name: string };
  bal: { total: number }; finalSmall: number; finalBig: number;
  finalChamber: string; resultingBagType: string;
  transferInvoiceNumber: string | null | undefined,
  effectiveRentBal: RentBalance; userId: string; session: mongoose.ClientSession;
  repackHamaliCharge?: number; repackHamaliRate?: number; repackedCount?: number; isExplicitRepack?: boolean;
}

export async function createTransferMovement(
  params: CreateTransferMovementParams,
): Promise<InternalMovementRecord> {
  const {
    movementId, facilityId, input, grn, newCustomer, bal,
    finalSmall, finalBig, finalChamber, resultingBagType,
    transferInvoiceNumber,
    effectiveRentBal,
    repackHamaliCharge = 0,
    repackHamaliRate = 0,
    repackedCount = finalSmall + finalBig,
    isExplicitRepack = false,
    userId, session,
  } = params;

  const docs = await InternalMovementModel.create(
    [
      {
        id: movementId, facilityId, movementType: 'TRANSFER_OWNERSHIP',
        movementDate: input.movementDate, grnId: grn.id, grnNumber: grn.grnNumber,
        fromCustomerId: grn.customerId, fromCustomerName: grn.customerName,
        toCustomerId: newCustomer.id, toCustomerName: newCustomer.name,
        totalBagsMoved: bal.total, smallBagsMoved: finalSmall, bigBagsMoved: finalBig,
        destinationChamber: finalChamber, resultingBagType,
        transferInvoiceNumber: transferInvoiceNumber ?? null,
        hamaliBags: isExplicitRepack ? repackedCount : undefined,
        hamaliRate: isExplicitRepack ? repackHamaliRate : undefined,
        hamaliCharge: isExplicitRepack ? repackHamaliCharge : undefined,
        referenceWeight: input.referenceWeight ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        sourceBagType: input.sourceBagType ?? resultingBagType,
        sourceBagCategory: input.sourceBagCategory ?? resultingBagType,
        sourceQuantity: input.sourceQuantity ?? null,
        sourceBagPrice: input.sourceBagPrice ?? null,
        sourceSeasonalBagPrice: input.sourceSeasonalBagPrice ?? null,
        sourceMonthlyBagPrice: input.sourceMonthlyBagPrice ?? null,
        financialSnapshot: {
          rentAmount: effectiveRentBal.rentAmount,
          totalPaid: effectiveRentBal.totalPaid,
          remainingBalance: effectiveRentBal.remainingBalance,
          paymentStatus: effectiveRentBal.paymentStatus,
          rentState: effectiveRentBal.rentState,
          hamaliAmount: repackHamaliCharge,
        },
        remarks: input.remarks.trim(), performedBy: userId, createdAt: new Date(),
      },
    ],
    { session, ordered: true },
  );

  return docs[0].toObject() as InternalMovementRecord;
}

/** Finalizes completed post-origin periods in RentExtensionModel so subsequent transfers/outwards never double-bill. */
export async function finalizeTransferCompletedExtensions(params: {
  facilityId: string;
  grn: {
    id: string; grnNumber: string; date: Date; commodityId: string; bagType: string;
    rentType: string; bags: number; rentAmount?: number | null; rentMonths?: number | null;
    bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null;
  };
  confSmall: number; confBig: number; totalBags: number; isHybrid: boolean;
  movementDate: Date; billedKeys: string[]; input: TransferOwnershipInput;
  existing: Array<{ seasonYear: number; period: ExtensionPeriod }>;
  userId: string; session: mongoose.ClientSession;
}): Promise<string[]> {
  const { facilityId, grn, confSmall, confBig, totalBags, isHybrid, movementDate, billedKeys, input, existing, userId, session } = params;
  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType as 'Seasonal' | 'Monthly' | 'Seasonal_3M', inwardDate: grn.date, asOfDate: movementDate,
  });
  if (effectiveRentType !== 'Seasonal' || totalBags <= 0) return [];
  const { completedPeriods } = resolveCompletedMergePeriods({
    inwardDate: grn.date, movementDate, billedExtensionKeys: billedKeys,
  });
  const originSeason = seasonYearForInwardDate(grn.date);
  const effBagType: BagType = isHybrid ? 'Hybrid' : (input.sourceBagType ?? (grn.bagType as BagType));
  const legacySingle = grn.bagPrice ?? deriveBagPrice({
    rentType: effectiveRentType, bags: grn.bags, bagPrice: grn.bagPrice,
    rentMonths: grn.rentMonths ?? null, rentAmount: grn.rentAmount ?? 0,
  }) ?? null;
  const createdKeys: string[] = [];
  for (const p of completedPeriods) {
    if (existing.some((e) => e.seasonYear === p.seasonYear && e.period === p.period)) continue;
    if (p.period === 'SEASON' && p.seasonYear === originSeason) continue;
    const override = p.period === 'SEASON'
      ? (input.sourceSeasonalBagPrice ?? input.sourceBagPrice ?? null)
      : (input.sourceMonthlyBagPrice ?? input.sourceBagPrice ?? null);
    let pair = isHybrid && typeof override === 'number' && override > 0
      ? { smallRate: override, bigRate: override }
      : await commodityRateService.resolvePeriodPair(grn.commodityId, p.period, legacySingle);
    if (!pair && (grn.smallBagPrice != null || grn.bigBagPrice != null)) {
      const sR = grn.smallBagPrice ?? grn.bigBagPrice ?? 0;
      const bR = grn.bigBagPrice ?? grn.smallBagPrice ?? 0;
      if (sR > 0 || bR > 0) pair = { smallRate: sR, bigRate: bR };
    }
    if (!pair || (pair.smallRate <= 0 && pair.bigRate <= 0)) continue;
    const { calculatedAmount, bagRate } = resolvePeriodEffectiveRate({
      period: p.period as ExtensionPeriod, bagType: effBagType,
      snapshotSmallBags: isHybrid ? totalBags : confSmall, snapshotBigBags: isHybrid ? 0 : confBig,
      smallRate: pair.smallRate, bigRate: pair.bigRate,
    });
    if (calculatedAmount <= 0) continue;
    await RentExtensionModel.create([{
      id: `re-${randomUUID()}`, facilityId, grnId: grn.id, grnNumber: grn.grnNumber,
      seasonYear: p.seasonYear, period: p.period as ExtensionPeriod,
      snapshotDate: extensionSnapshotDate(p.seasonYear, p.period as ExtensionPeriod),
      snapshotBags: totalBags, bagRate, calculatedAmount, manualAmount: null, finalAmount: calculatedAmount,
      overrideReason: null, overriddenBy: null, overriddenAt: null, finalizedBy: userId, finalizedAt: movementDate,
    }], { session });
    createdKeys.push(p.key);
  }
  return createdKeys;
}
