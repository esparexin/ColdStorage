import type mongoose from 'mongoose';
import { resolveInclusiveBillingBreakdown, validateSubscriptionRateAboveHamali } from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { resolveEffectiveHamaliRate } from '../../common/hamali-resolution.js';

export async function legacyHamaliRate(commodityId: string, session: mongoose.ClientSession) {
  const commodity = await CommodityModel.findOne({ id: commodityId }, null, { session }).lean().exec();
  return resolveEffectiveHamaliRate(null, commodity);
}

/** The transaction validates available stock and replay before pricing the physical release. */
export async function resolveFirstSeasonOutwardShare(input: {
  facilityId: string;
  grn: {
    id: string;
    bags: number;
    activeHamaliRate?: number | null;
    activeMovementId?: string | null;
    commodityId: string;
    commodityName: string;
    hamaliRate?: number | null;
    hamaliAmount?: number | null;
  };
  withdrawnTotal: number;
  expectedRentCharge: number;
  hamaliIncludedInExpectedRent?: boolean;
  hamaliAlreadySettled?: boolean;
  session: mongoose.ClientSession;
}): Promise<{ share: number; hamaliRate: number }> {
  const { grn, withdrawnTotal, session } = input;
  const agreed = grn.activeMovementId ? grn.activeHamaliRate : grn.hamaliAmount === 0 ? 0 : grn.hamaliRate;
  const hamaliRate = agreed ?? await legacyHamaliRate(grn.commodityId, session);
  // Validate only an actual bundled period. Net storage or zero rent may be below Hamali.
  if (input.hamaliIncludedInExpectedRent && !input.hamaliAlreadySettled && withdrawnTotal > 0 && input.expectedRentCharge > 0) {
    const invalid = validateSubscriptionRateAboveHamali(input.expectedRentCharge / withdrawnTotal, hamaliRate, 'Outward rent');
    if (invalid) throw new Error(invalid);
  }
  const billing = resolveInclusiveBillingBreakdown({
    grossRentTotal: input.expectedRentCharge, bags: withdrawnTotal, hamaliRate,
    hasBilledStoragePeriod: input.expectedRentCharge > 0,
    isRatesInclusiveOfHamali: Boolean(input.hamaliIncludedInExpectedRent),
    inwardHamaliAlreadySettled: input.hamaliAlreadySettled,
  });
  return { share: billing.additionalHamaliAmount, hamaliRate };
}
