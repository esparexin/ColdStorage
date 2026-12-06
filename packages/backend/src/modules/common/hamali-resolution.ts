import type mongoose from 'mongoose';
import {
  calculateHamaliAmount,
  deriveNetStorageRate,
  resolveEffectiveHamaliRate,
  seasonYearForInwardDate,
  type CommodityHamaliConfig,
  type RepackBillingDecision,
} from '@cold-storage/contracts';
import { DeliveryChallanModel } from '../../database/models/delivery-challan.model.js';
import { GrnModel } from '../../database/models/grn.model.js';
import { InternalMovementModel } from '../../database/models/internal-movement.model.js';

/**
 * Hamali internal-only SSOT (Multi-Season Hamali Accounting).
 *
 * - Commodity-level `isHamaliApplicable` + `hamaliRate` is the master config,
 *   read live at calculation time.
 * - Inward Hamali is a one-time physical handling labor charge assessed on inward intake.
 * - Multi-season lifecycle: Hamali is charged once at intake. Passive monthly extensions
 *   and seasonal renewals never add new hamali charges, and the original unpaid
 *   inward hamali obligation is preserved across seasons until collected.
 * - Price Controller `CommodityRate.hamaliRate` is never consumed.
 * - One-time charge: `calculateHamaliAmount(bags, rate)` without rent months.
 */

export type HamaliCommodityConfig = CommodityHamaliConfig;
export { resolveEffectiveHamaliRate };

/**
 * Full inward Hamali for a GRN's intake bag count.
 * Preserved across monthly extensions and seasonal renewals without re-charging.
 * Uses snapshotted rate/amount when present on the GRN; falls back to live config
 * for legacy GRNs without inventing historical rates.
 */
export function computeFirstSeasonHamali(
  grnBags: number,
  commodity: HamaliCommodityConfig | null | undefined,
  storedHamaliRate?: number | null,
  storedHamaliAmount?: number | null,
): number {
  if (storedHamaliAmount !== null && storedHamaliAmount !== undefined && storedHamaliAmount >= 0) {
    return storedHamaliAmount;
  }
  return calculateHamaliAmount(grnBags, resolveEffectiveHamaliRate(storedHamaliRate, commodity));
}

export interface PriorLifecycleBillingState {
  priorHamaliAlreadyBilled: boolean;
  alreadyBilledHamali: number;
  priorActiveDeliveredRent: number;
}

/**
 * Queries authoritative DeliveryChallan & InternalMovement records for a GRN's
 * current/prior bag lifecycle (never relying on challan prefixes or `grn.hamaliAmount` alone).
 */
export async function resolvePriorLifecycleBillingState(params: {
  facilityId: string;
  grnId: string;
  activeMovementId?: string | null;
  movementDate: Date;
  isMonthly?: boolean;
  session: mongoose.ClientSession;
}): Promise<PriorLifecycleBillingState> {
  const { facilityId, grnId, activeMovementId, movementDate, isMonthly = false, session } = params;
  const challans = await DeliveryChallanModel.find(
    { facilityId, grnId, status: 'ISSUED' },
    null,
    { session },
  ).lean().exec();

  const currentSeason = seasonYearForInwardDate(movementDate);
  let priorHamaliAlreadyBilled = false;
  let alreadyBilledHamali = 0;
  let priorActiveDeliveredRent = 0;

  for (const c of challans) {
    if (c.billScope === 'REPACK_NEW_BAGS' && activeMovementId && c.movementId === activeMovementId) {
      priorHamaliAlreadyBilled = true;
      alreadyBilledHamali = Number((alreadyBilledHamali + (c.billedHamaliAmount ?? 0)).toFixed(2));
    } else if (c.billScope === 'MOVEMENT_SETTLEMENT' && (activeMovementId ? c.movementId === activeMovementId : c.movementId == null)) {
      alreadyBilledHamali = Number((alreadyBilledHamali + (c.billedHamaliAmount ?? 0)).toFixed(2));
    }
    if (c.billScope === 'OUTWARD' && !isMonthly && seasonYearForInwardDate(c.date) === currentSeason) {
      priorActiveDeliveredRent = Number((priorActiveDeliveredRent + (c.billedNetRentAmount ?? c.rentCharge ?? 0)).toFixed(2));
    }
  }

  return { priorHamaliAlreadyBilled, alreadyBilledHamali, priorActiveDeliveredRent };
}

export interface ActiveLifecycleOutwardHamaliState {
  hasLifecycleContext: boolean;
  generationMode: RepackBillingDecision | null;
  billedHamaliAlreadySettled: boolean;
  billedHamaliRate: number;
  totalBilledHamaliBags: number;
  alreadyCreditedOutwardBags: number;
  repackMovementDate?: Date | null;
}

function emptyOutwardState(): ActiveLifecycleOutwardHamaliState {
  return { hasLifecycleContext: false, generationMode: null, billedHamaliAlreadySettled: false, billedHamaliRate: 0, totalBilledHamaliBags: 0, alreadyCreditedOutwardBags: 0, repackMovementDate: null };
}

export async function resolveActiveLifecycleOutwardHamaliState(params: {
  facilityId: string;
  grnId: string;
  activeMovementId?: string | null;
  session: mongoose.ClientSession;
}): Promise<ActiveLifecycleOutwardHamaliState> {
  const { facilityId, grnId, activeMovementId, session } = params;
  if (!activeMovementId || typeof InternalMovementModel?.findOne !== 'function' || typeof DeliveryChallanModel?.find !== 'function') {
    return emptyOutwardState();
  }

  const [movementDoc, challans] = await Promise.all([
    InternalMovementModel.findOne({ facilityId, id: activeMovementId }, null, { session }).lean().exec(),
    DeliveryChallanModel.find(
      { facilityId, grnId, movementId: activeMovementId, status: 'ISSUED' },
      null,
      { session },
    ).lean().exec(),
  ]);

  let totalBilledHamaliBags = 0;
  let alreadyCreditedOutwardBags = 0;
  let billedHamaliRate = Number(movementDoc?.hamaliRate ?? 0);
  let hasImmediateBill = false;

  for (const c of challans) {
    if (c.billScope === 'REPACK_NEW_BAGS') {
      hasImmediateBill = true;
      totalBilledHamaliBags += c.billedHamaliBags ?? (c.smallBags + c.bigBags);
      if ((c.billedHamaliRate ?? 0) > 0) billedHamaliRate = Number(c.billedHamaliRate);
    } else if (c.billScope === 'OUTWARD' && (c.billedHamaliAmount ?? 0) === 0 && c.hamaliGenerationMode === 'GENERATE') {
      alreadyCreditedOutwardBags += c.smallBags + c.bigBags;
    }
  }

  const generationMode = movementDoc?.hamaliGenerationMode ?? (hasImmediateBill ? 'GENERATE' : null);
  return {
    hasLifecycleContext: true, generationMode, billedHamaliAlreadySettled: hasImmediateBill && generationMode === 'GENERATE',
    billedHamaliRate, totalBilledHamaliBags, alreadyCreditedOutwardBags, repackMovementDate: movementDoc?.movementDate ?? null,
  };
}

export async function resolveOutwardLifecycleContext(params: {
  grnId: string; facilityId?: string | null; hamaliRate?: number | null; hamaliAmount?: number | null;
  activeMovementId?: string | null; activeHamaliRate?: number | null;
  session: mongoose.ClientSession;
}): Promise<{ hamaliRateOverride: number | null; activeMovementId: string | null; outwardState: ActiveLifecycleOutwardHamaliState }> {
  const emptyState = emptyOutwardState();
  if (!params.grnId) return { hamaliRateOverride: null, activeMovementId: null, outwardState: emptyState };
  const canQueryGrn = typeof GrnModel?.findOne === 'function';
  const grnDoc = params.activeMovementId !== undefined || !canQueryGrn
    ? { facilityId: params.facilityId ?? null, hamaliRate: params.hamaliRate ?? null, hamaliAmount: params.hamaliAmount ?? null, activeMovementId: params.activeMovementId ?? null, activeHamaliRate: params.activeHamaliRate ?? null }
    : await GrnModel.findOne({ id: params.grnId }, { facilityId: 1, hamaliRate: 1, hamaliAmount: 1, activeMovementId: 1, activeHamaliRate: 1 }, { session: params.session }).lean().exec();
  const activeMovementId = grnDoc?.activeMovementId ?? null;
  let outwardState = grnDoc?.facilityId && activeMovementId
    ? await resolveActiveLifecycleOutwardHamaliState({ facilityId: grnDoc.facilityId, grnId: params.grnId, activeMovementId, session: params.session })
    : emptyState;
  let hamaliRateOverride: number | null;
  if (activeMovementId) {
    hamaliRateOverride = (grnDoc?.activeHamaliRate ?? outwardState.billedHamaliRate) > 0
      ? Number(grnDoc?.activeHamaliRate ?? outwardState.billedHamaliRate)
      : (typeof grnDoc?.hamaliRate === 'number' ? grnDoc.hamaliRate : null);
  } else {
    hamaliRateOverride = grnDoc?.hamaliAmount === 0 ? 0 : (typeof grnDoc?.hamaliRate === 'number' ? grnDoc.hamaliRate : null);
    if ((hamaliRateOverride ?? 0) > 0 && grnDoc?.facilityId && typeof DeliveryChallanModel?.find === 'function') {
      const priorSettle = await DeliveryChallanModel.find(
        { facilityId: grnDoc.facilityId, grnId: params.grnId, billScope: 'MOVEMENT_SETTLEMENT', status: 'ISSUED' },
        { billedHamaliAmount: 1, billedHamaliRate: 1, billedHamaliBags: 1 },
        { session: params.session },
      ).lean().exec();
      const settledAmt = priorSettle.reduce((s, c) => s + Number(c.billedHamaliAmount ?? 0), 0);
      if (settledAmt > 0) {
        outwardState = { ...emptyState, billedHamaliAlreadySettled: true, billedHamaliRate: Number(hamaliRateOverride ?? 0) };
      }
    }
  }
  return { hamaliRateOverride, activeMovementId, outwardState };
}

export function applyLifecycleOutwardAdjustment(params: {
  outwardState: ActiveLifecycleOutwardHamaliState;
  seasonalRates: { small: number; big: number };
  effectiveHamaliRate: number | null;
}): { seasonalRates: { small: number; big: number }; hamaliRateForBreakdown: number | undefined } {
  const hRate = params.outwardState.billedHamaliRate > 0 ? params.outwardState.billedHamaliRate : (params.effectiveHamaliRate ?? 0);
  if (params.outwardState.billedHamaliAlreadySettled && hRate > 0) {
    return {
      seasonalRates: {
        small: deriveNetStorageRate(params.seasonalRates.small, hRate),
        big: deriveNetStorageRate(params.seasonalRates.big, hRate),
      },
      hamaliRateForBreakdown: 0,
    };
  }
  return { seasonalRates: params.seasonalRates, hamaliRateForBreakdown: hRate > 0 ? hRate : undefined };
}

export function deductImmediateRepackMonthlyCredit(params: {
  grossRent: number; withdrawnTotal: number; outwardState: ActiveLifecycleOutwardHamaliState; effectiveHamaliRate: number | null;
}): number {
  const { grossRent, withdrawnTotal, outwardState, effectiveHamaliRate } = params;
  if (!outwardState.billedHamaliAlreadySettled || withdrawnTotal <= 0) return grossRent;
  const hRate = outwardState.billedHamaliRate > 0 ? outwardState.billedHamaliRate : (effectiveHamaliRate ?? 0);
  if (hRate <= 0) return grossRent;
  const creditBags = Math.min(withdrawnTotal, Math.max(0, outwardState.totalBilledHamaliBags - outwardState.alreadyCreditedOutwardBags));
  const credit = calculateHamaliAmount(creditBags, hRate);
  return Math.max(0, grossRent - credit);
}

export async function buildOutwardChallanSnapshot(params: {
  grn: { id: string; facilityId?: string | null; hamaliRate?: number | null; hamaliAmount?: number | null; activeMovementId?: string | null; activeHamaliRate?: number | null };
  withdrawnTotal: number;
  deliveryRentCharge: number;
  session: mongoose.ClientSession;
}): Promise<{
  movementId: string | null; billScope: 'OUTWARD'; hamaliGenerationMode: RepackBillingDecision | null;
  billedHamaliRate: number | null; billedHamaliBags: number; billedNetRentAmount: number; billedHamaliAmount: number;
}> {
  const ctx = await resolveOutwardLifecycleContext({
    grnId: params.grn.id,
    facilityId: params.grn.facilityId,
    hamaliRate: params.grn.hamaliRate,
    hamaliAmount: params.grn.hamaliAmount,
    activeMovementId: params.grn.activeMovementId,
    activeHamaliRate: params.grn.activeHamaliRate,
    session: params.session,
  });
  const hRate = ctx.hamaliRateOverride ?? params.grn.hamaliRate ?? 0;
  const billedHamaliAmount = !ctx.outwardState.billedHamaliAlreadySettled && hRate > 0 && params.deliveryRentCharge > 0
    ? Math.min(params.deliveryRentCharge, calculateHamaliAmount(params.withdrawnTotal, hRate))
    : 0;
  return {
    movementId: ctx.activeMovementId, billScope: 'OUTWARD', hamaliGenerationMode: ctx.outwardState.generationMode,
    billedHamaliRate: ctx.outwardState.billedHamaliAlreadySettled ? 0 : (hRate > 0 ? hRate : null),
    billedHamaliBags: billedHamaliAmount > 0 ? params.withdrawnTotal : 0,
    billedNetRentAmount: Number(Math.max(0, params.deliveryRentCharge - billedHamaliAmount).toFixed(2)),
    billedHamaliAmount,
  };
}
