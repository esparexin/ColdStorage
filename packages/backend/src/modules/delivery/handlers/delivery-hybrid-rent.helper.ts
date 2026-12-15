import { readHybridHamali } from '../../common/hybrid-hamali.helper.js';
import type mongoose from 'mongoose';
import {
  hybridPriceError, hybridReleaseAmount, resolveHybridPrice, type Grn,
  resolveCompletedMonthlyPreRepackCycles,
  type RentType,
} from '@cold-storage/contracts';
import {
  deductImmediateRepackMonthlyCredit,
  type ActiveLifecycleOutwardHamaliState,
} from '../../common/hamali-resolution.js';

export interface ComputeHybridDeliveryRentParams {
  grn: Partial<Pick<Grn, 'facilityId' | 'hamaliRate' | 'activeHamaliRate' | 'activeMovementId'>> & {
    date: Date;
    rentType: RentType;
    commodityId: string;
    hamaliAmount?: number | null;
    bagType?: string | null;
    bagPrice?: number | null;
    smallBagPrice?: number | null;
    bigBagPrice?: number | null;
  };
  withdrawnTotal: number;
  unclassifiedDispatch?: boolean;
  deliveryDate: Date;
  isSeasonalEval: boolean;
  effectiveHamaliRate: number | null;
  outwardState?: ActiveLifecycleOutwardHamaliState;
  bagPrice?: number | null;
  session: mongoose.ClientSession;
}

export async function computeHybridDeliveryRent(
  params: ComputeHybridDeliveryRentParams,
): Promise<{ expectedRentCharge: number; effectiveRates: { small: number; big: number }; hamaliIncludedInExpectedRent: boolean }> {
  const { grn, withdrawnTotal, deliveryDate, outwardState } = params;
  const { price } = resolveHybridPrice(params.unclassifiedDispatch ? null : grn, params.bagPrice);
  if (price == null) throw new Error('Hybrid price is required');
  const settled = Boolean(outwardState?.billedHamaliAlreadySettled);
  let hamali = outwardState?.billedHamaliRate || params.effectiveHamaliRate || 0;
  if (!settled && grn.facilityId && (grn.activeMovementId || grn.hamaliAmount !== 0)) {
    hamali = await readHybridHamali(grn.commodityId, deliveryDate, params.session);
    // Only the transaction-local GRN feeds the downstream share and bill snapshot.
    if (grn.activeMovementId) grn.activeHamaliRate = hamali;
    else grn.hamaliRate = hamali;
  }
  const error = hybridPriceError(price, hamali);
  if (error) throw new Error(error);

  const immediate = grn.rentType === 'Monthly' && !params.isSeasonalEval &&
    outwardState?.generationMode === 'GENERATE' &&
    resolveCompletedMonthlyPreRepackCycles(grn.date, outwardState.repackMovementDate, deliveryDate) === 0;
  const grossRent = hybridReleaseAmount(withdrawnTotal, price, settled && !immediate ? hamali : 0);
  const expectedRentCharge = immediate && outwardState
    ? deductImmediateRepackMonthlyCredit({ grossRent, withdrawnTotal, outwardState, effectiveHamaliRate: hamali })
    : grossRent;
  return {
    expectedRentCharge, effectiveRates: { small: price, big: price },
    hamaliIncludedInExpectedRent: !settled,
  };
}
