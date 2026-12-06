import type { BagType } from './bags.js';
import { resolveCommodityRateAtDate, type RateVersionSnapshot } from './commodity-rate.js';
import { deriveNetStorageRate } from './hamali.js';
import { calculateMonthlyElapsedCycles, calculateRentAmount, resolveMonthlyCycleBoundaryDates } from './pricing.js';

export interface MonthlySubscriptionCycleDetail {
  cycleIndex: number;
  boundaryDate: Date | null;
  smallRate: number;
  bigRate: number;
  singleRate: number;
  amount: number;
}

export interface CalculateBoundaryMonthlyInput {
  inwardDate?: Date | string | null;
  deliveryDate?: Date | string | null;
  rentMonths?: number | null;
  cycleCountOverride?: number;
  bagType?: BagType;
  bagCategory?: string | null;
  smallBags: number;
  bigBags: number;
  totalBags: number;
  cycle0Rates: { small: number; big: number; single?: number | null };
  monthlyRateDoc?: RateVersionSnapshot | null;
  startCycleIndex?: number;
  /** Cycle index treated as first eligible for one-time Hamali (defaults to 0). */
  firstEligibleCycleIndex?: number;
  hamaliRate?: number | null;
  isHamaliApplicable?: boolean;
  isRatesInclusiveOfHamali?: boolean;
  hamaliAlreadySettled?: boolean;
}

/**
 * Single SSOT for multi-cycle Monthly subscription & Seasonal_3M extra-month billing.
 * Cycle 0 (first eligible) uses inclusive agreed/controller rates; every subsequent
 * cycle (c >= 1) resolves boundary-effective rates and deducts applicable Hamali.
 */
export function calculateBoundaryMonthlySubscription(
  input: CalculateBoundaryMonthlyInput,
): { totalRent: number; cycles: MonthlySubscriptionCycleDetail[] } {
  const startIdx = input.startCycleIndex ?? 0;
  const firstEligibleIdx = input.firstEligibleCycleIndex ?? 0;
  let boundaries: Array<Date | null>;
  if (input.inwardDate && input.deliveryDate) {
    const all = resolveMonthlyCycleBoundaryDates(input.inwardDate, input.deliveryDate);
    boundaries = input.cycleCountOverride != null
      ? all.slice(startIdx, startIdx + Math.max(0, input.cycleCountOverride))
      : all.slice(startIdx);
  } else {
    const fallbackCount = input.cycleCountOverride ?? Math.max(
      1,
      input.rentMonths ?? (input.inwardDate && input.deliveryDate ? calculateMonthlyElapsedCycles(input.inwardDate, input.deliveryDate) : 1),
    );
    boundaries = Array.from({ length: Math.max(0, fallbackCount) }, () => null);
  }
  if (boundaries.length === 0 || input.totalBags <= 0) {
    return { totalRent: 0, cycles: [] };
  }

  const isSplit = input.bagType === 'S+B' || input.bagType === 'S/B';
  const isInclusive = input.isRatesInclusiveOfHamali ?? true;
  const hamaliEnabled = input.isHamaliApplicable ?? (typeof input.hamaliRate === 'number' && input.hamaliRate > 0);
  const cycles: MonthlySubscriptionCycleDetail[] = boundaries.map((boundaryDate, idx) => {
    const absIdx = startIdx + idx;
    const isFirstEligible = !input.hamaliAlreadySettled && absIdx === firstEligibleIdx;
    const resolved = absIdx > 0 && input.monthlyRateDoc && boundaryDate
      ? resolveCommodityRateAtDate(input.monthlyRateDoc, boundaryDate)
      : null;
    const rawSmall = resolved ? resolved.smallRate : input.cycle0Rates.small;
    const rawBig = resolved ? (resolved.bigRate ?? resolved.smallRate) : input.cycle0Rates.big;
    const rawSingle = resolved
      ? (input.bagType === 'B' ? (resolved.bigRate ?? resolved.smallRate) : resolved.smallRate)
      : (input.cycle0Rates.single ?? (input.bagType === 'B' ? input.cycle0Rates.big : input.cycle0Rates.small));
    const effHamali = hamaliEnabled ? (resolved?.hamaliRate ?? input.hamaliRate ?? 0) : 0;
    const deduct = !isFirstEligible && isInclusive && effHamali > 0;
    const smallRate = deduct ? deriveNetStorageRate(rawSmall, effHamali) : rawSmall;
    const bigRate = deduct ? deriveNetStorageRate(rawBig, effHamali) : rawBig;
    const singleRate = deduct ? deriveNetStorageRate(rawSingle, effHamali) : rawSingle;
    const amount = calculateRentAmount({
      rentType: 'Monthly',
      bags: input.totalBags,
      bagType: input.bagType,
      bagCategory: input.bagCategory,
      smallBags: input.smallBags,
      bigBags: input.bigBags,
      ...(isSplit ? { smallBagPrice: smallRate, bigBagPrice: bigRate } : { bagPrice: singleRate }),
      rentMonths: 1,
    });
    return { cycleIndex: absIdx, boundaryDate, smallRate, bigRate, singleRate, amount };
  });

  const totalRent = Number(cycles.reduce((sum, c) => sum + c.amount, 0).toFixed(2));
  return { totalRent, cycles };
}

/**
 * Completed Monthly cycles prior to a physical repack movement on the same GRN.
 * Excluded from post-repack outward billing because `del-rpk-old-` settles them on old bags.
 */
export function resolveCompletedMonthlyPreRepackCycles(
  inwardDate: Date | string,
  repackMovementDate?: Date | string | null,
  deliveryDate?: Date | string | null,
): number {
  if (!repackMovementDate) return 0;
  if (deliveryDate) {
    const repDay = new Date(repackMovementDate).toISOString().slice(0, 10);
    const delDay = new Date(deliveryDate).toISOString().slice(0, 10);
    if (repDay > delDay) return 0;
  }
  return Math.max(0, calculateMonthlyElapsedCycles(inwardDate, repackMovementDate) - 1);
}
