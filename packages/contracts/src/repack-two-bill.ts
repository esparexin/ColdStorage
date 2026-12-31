import { type BagType } from './bags.js';
import { hasCompletedStorage, resolveCalendarPeriodRates } from './calendar-rates.js';
import type { RateVersionSnapshot } from './commodity-rate.js';
import type { RentType } from './grn-rent.js';
import { calculateHamaliAmount } from './hamali.js';
import type { HybridRenewal } from './hybrid-subscription.js';
import {
  resolveHybridPriorStockPricing,
  type PeriodRatesByKey,
  type YearlyHybridRates,
} from './hybrid-year-rates.js';
import { resolveCompletedMergePeriods, resolveUncompletedPeriodKeys } from './merge-periods.js';
import { resolveInitialSubscriptionRates, completedThreeMonthStorage, calculateBoundaryMonthlySubscription, resolveCompletedMonthlyPreRepackCycles } from './monthly-boundary-pricing.js';
import { calculateMonthlyElapsedCycles } from './pricing.js';
import { seasonYearForInwardDate } from './rent-extension.js';
import { calculateOutwardSeasonalBreakdown, resolveSeasonalElapsedPeriods } from './seasonal-periods.js';
// Keep the original monthly anniversary. Seasonal periods use calendar boundaries.
export function activeStorageStart<T extends Date | string>(
  grn: { date: T; completedRentThrough?: T | null; rentType?: RentType | null },
): T {
  return grn.rentType !== 'Seasonal_3M' && grn.completedRentThrough &&
    settledStoragePeriods(grn.date, grn.completedRentThrough).length > 0
    ? grn.completedRentThrough : grn.date;
}
export function settledStoragePeriods(inwardDate: Date | string, through?: Date | string | null): string[] {
  return through ? resolveCompletedMergePeriods({
    inwardDate, movementDate: through, billedExtensionKeys: [],
  }).completedPeriods.map(p => p.key) : [];
}
export interface RepackPriorStockBillSummary {
  amount: number;
  netRentAmount: number;
  hamaliAmount: number;
  hamaliBags: number;
  hamaliRate: number;
  smallBags: number;
  bigBags: number;
  bagType: BagType;
  periodRatesByKey?: PeriodRatesByKey;
  billedSmallRate?: number;
  billedBigRate?: number;
  bagPrice?: number;
  seasonalBagPrice?: number;
  monthlyBagPrice?: number;
}
export interface ComputeRepackPriorStockBillInput {
  inwardDate: Date | string; movementDate: Date | string; effectiveRentType: RentType; bagType: BagType;
  oldTotalBags: number; oldSmallBags: number; oldBigBags: number; isHybrid?: boolean;
  seasonalRates: { small: number; big: number }; monthlyRates: { small: number; big: number };
  bagPrice?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null;
  hamaliRate: number; intakeHamaliRate?: number | null; hamaliAlreadyZero?: boolean; excludePeriodKeys?: string[];
  completedRentThrough?: Date | string | null;
  seasonalRateDoc?: RateVersionSnapshot | null;
  monthlyRateDoc?: RateVersionSnapshot | null;
  storageOnly?: boolean; hybridRenewals?: HybridRenewal[]; lockedPeriodKeys?: string[];
  hybridMovement?: 'continuing' | 'mergeSource';
  yearlyHybridRates?: YearlyHybridRates;
  periodRatesByKey?: PeriodRatesByKey;
  storedRentAmount?: number | null;
  alreadyBilledAmount?: number | null; alreadyBilledHamali?: number | null;
}
/** Settles ONLY completed subscription periods (₹0 when none completed) plus unbilled historical Hamali. */
export function computeRepackPriorStockBill(params: ComputeRepackPriorStockBillInput): RepackPriorStockBillSummary | null {
  const {
    inwardDate, movementDate, effectiveRentType, bagType, oldTotalBags, oldSmallBags, oldBigBags,
    isHybrid = false, seasonalRates, monthlyRates, bagPrice, smallBagPrice, bigBagPrice,
    hamaliRate, hamaliAlreadyZero = false, excludePeriodKeys = [], alreadyBilledAmount = 0, alreadyBilledHamali = 0,
  } = params;
  if (oldTotalBags <= 0 || (params.storageOnly && !hasCompletedStorage(params))) return null;
  const hamaliForOld = hamaliAlreadyZero && !params.storageOnly ? 0 : Math.max(0, Number(hamaliRate ?? 0));
  const hybridHamali = params.intakeHamaliRate ?? hamaliForOld;
  const effSmall = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? oldTotalBags : oldSmallBags;
  const effBig = isHybrid && oldSmallBags === 0 && oldBigBags === 0 ? 0 : oldBigBags;
  const effBagType: BagType = isHybrid ? 'Hybrid' : bagType;
  const hyb = isHybrid && params.storageOnly ? resolveHybridPriorStockPricing({
    effectiveRentType, inwardDate, movementDate, completedRentThrough: params.completedRentThrough, excludePeriodKeys, lockedPeriodKeys: params.lockedPeriodKeys,
    seasonalSmall: seasonalRates.small, monthlySmall: monthlyRates.small, bagPrice, hamaliRate: hybridHamali,
    yearlyHybridRates: params.yearlyHybridRates, periodRatesByKey: params.periodRatesByKey, hybridMovement: params.hybridMovement,
  }) : null;
  if (hyb?.skip) return null;
  const effSeasonalRates = hyb ? { small: hyb.s, big: hyb.s } : seasonalRates;
  const effMonthlyRates = hyb ? { small: hyb.m, big: hyb.m } : monthlyRates;
  const effHamali = hyb ? hybridHamali : hamaliForOld;
  const unbilledCap = !params.storageOnly && hamaliForOld > 0 ? Math.max(0, calculateHamaliAmount(oldTotalBags, hamaliForOld) - Math.max(0, Number(alreadyBilledHamali ?? 0))) : 0;
  const initial = params.storageOnly && !isHybrid && effectiveRentType !== 'Seasonal' ? resolveInitialSubscriptionRates(
    { date: inwardDate, smallBagPrice, bigBagPrice, bagPrice, hamaliRate: params.intakeHamaliRate },
    effectiveRentType === 'Monthly' ? params.monthlyRateDoc : params.seasonalRateDoc, hamaliForOld,
  ) : undefined;
  let completedNetRent = 0, hamaliAmt = 0;
  let snapshotPeriodRates: PeriodRatesByKey | undefined;
  let snapshotSmallRate: number | undefined;
  let snapshotBigRate: number | undefined;
  const pos = (v?: number | null): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
  if (effectiveRentType === 'Seasonal_3M' && params.storageOnly) {
    const s3mBase = initial ?? effSeasonalRates;
    snapshotSmallRate = pos(s3mBase.small);
    snapshotBigRate = pos(s3mBase.big);
    completedNetRent = completedThreeMonthStorage({
      inwardDate, deliveryDate: movementDate, completedRentThrough: params.completedRentThrough, seasonalRates: s3mBase,
      smallBags: effSmall, bigBags: effBig, totalBags: oldTotalBags, bagType: effBagType, bagCategory: isHybrid ? 'Hybrid' : undefined,
      cycle0Rates: { ...effMonthlyRates, single: effMonthlyRates.small }, monthlyRateDoc: params.monthlyRateDoc,
      hamaliRate: effHamali, yearlyMonthlyRatesByYear: hyb?.yearlyMonthlyMap,
    });
  } else if (effectiveRentType === 'Monthly') {
    const startCycleIndex = resolveCompletedMonthlyPreRepackCycles(inwardDate, params.completedRentThrough, movementDate);
    const completedMonths = Math.max(0, calculateMonthlyElapsedCycles(inwardDate, movementDate) - 1 - startCycleIndex);
    const mCycle0 = initial ?? {
      small: isHybrid ? effMonthlyRates.small : smallBagPrice ?? effMonthlyRates.small,
      big: isHybrid ? effMonthlyRates.big : bigBagPrice ?? effMonthlyRates.big,
      single: isHybrid ? effMonthlyRates.small : (bagPrice ?? undefined),
    };
    snapshotSmallRate = pos(mCycle0.small);
    snapshotBigRate = pos(mCycle0.big);
    if (completedMonths === 0) hamaliAmt = unbilledCap;
    else {
      const fullHamali = !params.storageOnly && hamaliForOld > 0 ? calculateHamaliAmount(oldTotalBags, hamaliForOld) : 0;
      const hamaliDone = params.storageOnly || hamaliAlreadyZero || (fullHamali > 0 && Math.max(0, Number(alreadyBilledHamali ?? 0)) >= fullHamali);
      const { totalRent: completedInclusive } = calculateBoundaryMonthlySubscription({
        inwardDate, deliveryDate: movementDate, cycleCountOverride: completedMonths, startCycleIndex,
        bagType: effBagType, bagCategory: isHybrid ? 'Hybrid' : undefined, smallBags: effSmall, bigBags: effBig, totalBags: oldTotalBags,
        monthlyRateDoc: params.monthlyRateDoc, yearlyMonthlyRatesByYear: hyb?.yearlyMonthlyMap, hamaliRate: effHamali, hamaliAlreadySettled: hamaliDone,
        cycle0Rates: mCycle0,
      });
      if (hamaliDone) { hamaliAmt = 0; completedNetRent = completedInclusive; }
      else {
        const incH = effHamali > 0 ? Math.min(completedInclusive, fullHamali) : 0;
        hamaliAmt = Math.min(incH, unbilledCap);
        completedNetRent = Number(Math.max(0, completedInclusive - incH).toFixed(2));
      }
    }
  } else {
    const uncompletedKeys = resolveUncompletedPeriodKeys(inwardDate, movementDate);
    const originPeriodKey = resolveSeasonalElapsedPeriods(inwardDate, movementDate)[0]?.key ?? `SEASON_${seasonYearForInwardDate(inwardDate)}`;
    const excl = Array.from(new Set([...excludePeriodKeys, ...uncompletedKeys, ...settledStoragePeriods(inwardDate, params.completedRentThrough)]));
    const seasonalSettled = Boolean(hyb || params.storageOnly || hamaliAlreadyZero);
    const periodRatesByKey = params.periodRatesByKey ?? (hyb ? hyb.periodRatesByKey : params.storageOnly ? resolveCalendarPeriodRates({
      grn: { date: inwardDate, smallBagPrice, bigBagPrice, bagPrice: params.seasonalRateDoc ? null : bagPrice, hamaliRate: params.intakeHamaliRate ?? hamaliForOld },
      inwardDate, deliveryDate: movementDate, hamaliAlreadySettled: seasonalSettled, seasonalRateDoc: params.seasonalRateDoc,
      monthlyRateDoc: params.monthlyRateDoc, dispatchHamali: hamaliForOld, isHamaliApplicable: hamaliForOld > 0, fallbackMonthlyRates: effMonthlyRates,
    }) : undefined);
    const breakdown = calculateOutwardSeasonalBreakdown({
      periodRatesByKey, inwardDate, deliveryDate: movementDate, smallBags: effSmall, bigBags: effBig,
      seasonalRates: effSeasonalRates, monthlyRates: effMonthlyRates, excludePeriodKeys: excl,
      hamaliRate: effHamali, hamaliAlreadySettled: seasonalSettled,
    });
    completedNetRent = breakdown.netStorageRent ?? 0;
    snapshotSmallRate = pos(effSeasonalRates.small);
    snapshotBigRate = pos(effSeasonalRates.big);
    if (params.storageOnly && breakdown.periods.length > 0) {
      snapshotPeriodRates = Object.fromEntries(breakdown.periods.map((p) => [p.periodKey, { small: p.smallRate, big: p.bigRate }]));
    }
    if (breakdown.periods.some((p) => p.periodKey === originPeriodKey)) hamaliAmt = Math.min(unbilledCap, Math.max(0, (breakdown.includedHamaliAmount ?? 0) + breakdown.hamaliAmount));
    else if (!excludePeriodKeys.includes(originPeriodKey) && uncompletedKeys.includes(originPeriodKey)) hamaliAmt = unbilledCap;
    else hamaliAmt = breakdown.periods.length > 0 ? Math.min(unbilledCap, breakdown.hamaliAmount) : 0;
  }
  if (params.storageOnly) hamaliAmt = 0;
  const priorBilled = Math.max(0, Number(alreadyBilledAmount ||
    (params.storageOnly && !params.completedRentThrough ? params.storedRentAmount : 0) || 0));
  const netPayableTotal = Number(Math.max(0, Number((completedNetRent + hamaliAmt).toFixed(2)) - priorBilled).toFixed(2));
  if (netPayableTotal <= 0) return null;

  const adjNetRent = priorBilled > 0
    ? Number(Math.max(0, netPayableTotal - Math.min(netPayableTotal, hamaliAmt)).toFixed(2))
    : Number(completedNetRent.toFixed(2));
  const adjHamali = Number(Math.max(0, netPayableTotal - adjNetRent).toFixed(2));
  const resolvedSeasonalBagPrice = pos(hyb?.s ?? seasonalRates.small);
  const resolvedMonthlyBagPrice = pos(hyb?.m ?? monthlyRates.small);
  const snapshotFields = params.storageOnly ? {
    ...(snapshotPeriodRates ? { periodRatesByKey: snapshotPeriodRates } : {}),
    ...(snapshotSmallRate != null ? { billedSmallRate: snapshotSmallRate } : {}),
    ...(snapshotBigRate != null ? { billedBigRate: snapshotBigRate } : {}),
    ...(isHybrid && pos(bagPrice) ? { bagPrice: pos(bagPrice) } : {}),
    ...(isHybrid && resolvedSeasonalBagPrice ? { seasonalBagPrice: resolvedSeasonalBagPrice } : {}),
    ...(isHybrid && resolvedMonthlyBagPrice ? { monthlyBagPrice: resolvedMonthlyBagPrice } : {}),
  } : {};

  return {
    amount: netPayableTotal, netRentAmount: adjNetRent, hamaliAmount: adjHamali,
    hamaliBags: adjHamali > 0 && hamaliForOld > 0 ? oldTotalBags : 0,
    hamaliRate: adjHamali > 0 ? hamaliForOld : 0, smallBags: oldSmallBags, bigBags: oldBigBags, bagType,
    ...snapshotFields,
  };
}

export { computeRepackedProspectiveRent, type ComputeRepackedProspectiveRentInput } from './repack-prospective-rent.js';
