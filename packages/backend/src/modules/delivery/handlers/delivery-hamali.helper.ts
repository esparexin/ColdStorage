import type mongoose from 'mongoose';
import { physicalHamaliRate, resolveCommodityRateAtDate, resolveCommodityHamaliRate, resolvePhysicalOutward } from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { CommodityRateModel } from '../../../database/models/commodity-rate.model.js';
import { resolveOutwardLifecycleContext } from '../../common/hamali-resolution.js';

// For legacy intake only, hydrate the read model from a version covering the intake day.
export async function loadOutwardRates(grn: { commodityId: string; date: Date; hamaliRate?: number | null; activeHamaliRate?: number | null },
  deliveryDate: Date, session: mongoose.ClientSession) {
  const commodity = await CommodityModel.findOne({ id: grn.commodityId }, null, { session }).lean().exec();
  const docs = await CommodityRateModel.find({ commodityId: grn.commodityId, isActive: true }, null, { session }).lean().exec();
  const configuredHamali = physicalHamaliRate(deliveryDate, commodity ? resolveCommodityHamaliRate(commodity) : null, docs);
  if (commodity?.isHamaliApplicable && (commodity.hamaliRate ?? 0) <= 0) {
    throw new Error('Outward blocked — missing configured Hamali rate');
  }
  const intake = grn.hamaliRate ?? grn.activeHamaliRate ??
    docs.map(doc => resolveCommodityRateAtDate(doc, grn.date)?.hamaliRate).find(rate => rate != null);
  return { configuredHamali, intake };
}

export async function resolveFirstSeasonOutwardShare(input: {
  facilityId: string;
  grn: {
    id: string;
    bags: number;
    commodityId: string;
    commodityName: string;
    hamaliRate?: number | null;
    hamaliAmount?: number | null;
    activeHamaliRate?: number | null;
  };
  withdrawnTotal: number;
  expectedRentCharge: number;
  hamaliIncludedInExpectedRent?: boolean;
  hamaliAlreadySettled?: boolean;
  session: mongoose.ClientSession;
  configuredHamali?: number | null;
}) {
  const { grn, session, withdrawnTotal, expectedRentCharge } = input;
  const { configuredHamali } = input;
  const ctx = await resolveOutwardLifecycleContext({
    grnId: grn.id, facilityId: input.facilityId, hamaliRate: grn.hamaliRate, hamaliAmount: grn.hamaliAmount, session,
  });
  const settled = input.hamaliAlreadySettled || ctx.outwardState.billedHamaliAlreadySettled;
  const subscriptionHamali = ctx.hamaliRateOverride ?? grn.hamaliRate ?? 0;
  if (!settled && (configuredHamali ?? 0) > 0 && ctx.hamaliRateOverride == null && grn.hamaliRate == null) {
    throw new Error('Missing historical Hamali rate for the subscription');
  }
  const bill = resolvePhysicalOutward({
    gross: expectedRentCharge, bags: withdrawnTotal, subscriptionHamali, configuredHamali,
    settled, included: input.hamaliIncludedInExpectedRent,
  });
  if (!settled && withdrawnTotal > 0 && subscriptionHamali > 0 && expectedRentCharge <= withdrawnTotal * subscriptionHamali) {
    const perBagRent = Number((expectedRentCharge / withdrawnTotal).toFixed(2));
    throw new Error(
      `Outward rent per bag (₹${perBagRent} for ${withdrawnTotal} bags) must exceed the Hamali rate of ₹${subscriptionHamali}/bag for commodity '${grn.commodityName}'`,
    );
  }
  // Net Hamali delta = dispatch Hamali minus any subscription Hamali already embedded in expectedRentCharge.
  const embeddedHamali = Number((expectedRentCharge - bill.netStorageRent).toFixed(2));
  const share = Number((bill.hamaliAmount - embeddedHamali).toFixed(2));
  return {
    share,
    outwardSnapshot: {
      movementId: ctx.activeMovementId, billScope: 'OUTWARD' as const, hamaliGenerationMode: ctx.outwardState.generationMode,
      billedHamaliRate: settled ? 0 : bill.rate || null, billedHamaliBags: bill.hamaliAmount > 0 ? withdrawnTotal : 0,
      billedNetRentAmount: bill.netStorageRent, billedHamaliAmount: bill.hamaliAmount,
    },
  };
}
