import { resolveActiveStorageRent } from '../movement-historical-rent.helper.js';
import type mongoose from 'mongoose';
import {
  resolveEffectiveGrnRentType,
  type BagType,
  type RentType,
  type TransferOwnershipInput,
} from '@cold-storage/contracts';
import { computeRentBalance, type RentBalance } from '../../common/rent-balance.js';
import { resolveMovementObligation } from './resolve-movement-obligation.js';
import {
  resolveRepackFallbackRates,
} from '../target-prior-stock-bill.helper.js';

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
  updatedRentAmount: number | null;
  zeroHamali: boolean;
  fallbackRates: { smallRate: number; bigRate: number } | null;
}> {
  const {
    grn, isRepackedHybrid,
    resultingBagType, finalSmall, finalBig, transferHamaliRate, newRepackHamaliRate = transferHamaliRate,
    input, movementDate,
  } = params;

  const effectiveOldRentType = resolveEffectiveGrnRentType({
    rentType: grn.rentType, inwardDate: grn.date, asOfDate: movementDate,
  });
  const fallbackRates = await resolveRepackFallbackRates({
    date: grn.date, commodityId: grn.commodityId, session: params.session, effectiveRentType: effectiveOldRentType, isHybrid: isRepackedHybrid,
    smallBagPrice: grn.smallBagPrice, bigBagPrice: grn.bigBagPrice, bagPrice: grn.bagPrice,
  });

  const updatedRentAmount = await resolveActiveStorageRent(grn, movementDate, {
    rentType: effectiveOldRentType,
    resultingBagType: resultingBagType as BagType,
    newTotalBags: finalSmall + finalBig,
    newSmallBags: isRepackedHybrid ? 0 : finalSmall,
    newBigBags: isRepackedHybrid ? 0 : finalBig,
    previousRentAmount: grn.rentAmount,
    previousBagsForDerive: grn.bags,
    bagPrice: grn.bagPrice,
    smallBagPrice: grn.smallBagPrice ?? fallbackRates?.smallRate,
    bigBagPrice: grn.bigBagPrice ?? fallbackRates?.bigRate,
    fallbackRates,
    repackBagPrice: input.repackBagPrice ?? input.sourceBagPrice,
    repackSeasonalBagPrice: input.repackSeasonalBagPrice ?? input.sourceSeasonalBagPrice,
    repackMonthlyBagPrice: input.repackMonthlyBagPrice ?? input.sourceMonthlyBagPrice,
    hamaliRate: newRepackHamaliRate,
    storageOnly: true,
  }, params.session);

  return { updatedRentAmount, zeroHamali: true, fallbackRates };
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
