import type mongoose from 'mongoose';
import {
  computeRepackedProspectiveRent,
  resolveEffectiveGrnRentType,
  seasonYearForInwardDate,
  type BagType,
  type RentType,
  type TransferOwnershipInput,
} from '@cold-storage/contracts';
import { computeRentBalance, type RentBalance } from '../../common/rent-balance.js';
import { resolveMovementObligation } from './resolve-movement-obligation.js';
import {
  createTargetOldBagsBill,
  resolveOrZeroOldBagsBill,
  resolveRepackFallbackRates,
} from '../target-prior-stock-bill.helper.js';

/** Issues `del-rpk-old-` (assigned to Old Customer if `SETTLE_NOW`, New Customer if `AGREED_PENDING`) and computes repacked rent for Transfer + Repack. */
export async function applyTransferRepackTwoBillUpdates(params: {
  facilityId: string;
  grn: {
    id: string; grnNumber: string; customerId: string; customerName: string; commodityId: string;
    commodityName?: string | null; chamber?: string | null; date: Date; rentType: RentType;
    bags: number; rentAmount?: number | null; hamaliAmount?: number | null; hamaliRate?: number | null;
    activeMovementId?: string | null; activeHamaliRate?: number | null;
    bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null;
  };
  newCustomer: { id: string; name: string };
  balTotal: number; confSmall: number; confBig: number; isHybrid: boolean;
  isRepackedHybrid: boolean; resultingBagType: string; finalSmall: number; finalBig: number;
  transferHamaliRate: number; newRepackHamaliRate?: number; settlementBilledAmount: number;
  movementId?: string | null; hamaliGenerationMode?: 'GENERATE' | 'DEFER' | null;
  input: TransferOwnershipInput; movementDate: Date; userId: string; session: mongoose.ClientSession;
}): Promise<{
  updatedRentAmount: number;
  zeroHamali: boolean;
  fallbackRates: { smallRate: number; bigRate: number } | null;
}> {
  const {
    facilityId, grn, newCustomer, balTotal, confSmall, confBig, isHybrid, isRepackedHybrid,
    resultingBagType, finalSmall, finalBig, transferHamaliRate, newRepackHamaliRate = transferHamaliRate,
    settlementBilledAmount, movementId = null, hamaliGenerationMode = 'GENERATE',
    input, movementDate, userId, session,
  } = params;

  const effectiveOldRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate,
  });
  const originSeason = seasonYearForInwardDate(grn.date);
  const currentSeason = seasonYearForInwardDate(movementDate);
  const extraExcludePeriodKeys = originSeason < currentSeason ? [`SEASON_${originSeason}`] : [];

  const oldBagsBill = await resolveOrZeroOldBagsBill({
    facilityId,
    targetGrn: grn,
    input: {
      targetBagPrice: input.sourceBagPrice,
      targetSeasonalBagPrice: input.sourceSeasonalBagPrice,
      targetMonthlyBagPrice: input.sourceMonthlyBagPrice,
    },
    effectiveTargetRentType: effectiveOldRentType,
    effectiveBagType: isHybrid ? 'Hybrid' : 'S/B',
    isTargetHybrid: isHybrid,
    confirmedTotalBags: balTotal,
    snapshotSmallBags: isHybrid ? balTotal : confSmall,
    snapshotBigBags: isHybrid ? 0 : confBig,
    effectiveTargetHamaliRate: transferHamaliRate,
    moveDate: movementDate,
    alreadyBilledAmount: effectiveOldRentType === 'Monthly' ? settlementBilledAmount : 0,
    extraExcludePeriodKeys,
    session,
  });

  const billedCustomer = input.paymentDecision === 'SETTLE_NOW'
    ? { id: grn.customerId, name: grn.customerName }
    : { id: newCustomer.id, name: newCustomer.name };
  const oldBagsCreated = oldBagsBill
    ? await createTargetOldBagsBill({ facilityId, targetGrn: grn, billedCustomer, moveDate: movementDate, movementId, oldBagsBill, userId, session })
    : null;

  const fallbackRates = await resolveRepackFallbackRates({
    commodityId: grn.commodityId, effectiveRentType: effectiveOldRentType, isHybrid: isRepackedHybrid,
    smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice,
  });

  const updatedRentAmount = computeRepackedProspectiveRent({
    rentType: effectiveOldRentType,
    resultingBagType: resultingBagType as BagType,
    newTotalBags: finalSmall + finalBig,
    newSmallBags: isRepackedHybrid ? 0 : finalSmall,
    newBigBags: isRepackedHybrid ? 0 : finalBig,
    previousRentAmount: grn.rentAmount,
    previousBagsForDerive: grn.bags,
    bagPrice: grn.bagPrice,
    smallBagPrice: grn.smallBagPrice,
    bigBagPrice: grn.bigBagPrice,
    fallbackRates,
    repackBagPrice: input.repackBagPrice,
    repackSeasonalBagPrice: input.repackSeasonalBagPrice,
    repackMonthlyBagPrice: input.repackMonthlyBagPrice,
    hamaliRate: newRepackHamaliRate,
    hamaliGenerationMode: hamaliGenerationMode ?? 'GENERATE',
  });

  return { updatedRentAmount, zeroHamali: Boolean(oldBagsCreated) || (grn.hamaliAmount === 0), fallbackRates };
}

/** Recomputes snapshot RentBalance after Transfer+Repack challan issuance & rentAmount update. */
export async function refreshTransferRepackRentBalance(params: {
  facilityId: string; grnId: string; rentType: RentType; updatedRentAmount: number;
  totalBags: number; totalPaid: number; zeroHamali: boolean; currentHamaliShare: number;
  session: mongoose.ClientSession;
}): Promise<RentBalance> {
  const { facilityId, grnId, rentType, updatedRentAmount, totalBags, totalPaid, zeroHamali, currentHamaliShare, session } = params;
  const totalDue = await resolveMovementObligation(facilityId, {
    id: grnId,
    rentAmount: updatedRentAmount,
    rentType,
    hamaliShare: zeroHamali ? 0 : currentHamaliShare,
    remainingBags: totalBags,
    totalBags,
  }, session);
  return computeRentBalance(totalDue, totalPaid);
}
