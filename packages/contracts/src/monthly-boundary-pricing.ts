import { isHybridBagCategory, type BagType } from './bags.js';
import { resolveCommodityRateAtDate, type RateVersionSnapshot } from './commodity-rate.js';
import { toKolkataDateParts } from './date-kolkata.js';
import { deriveNetStorageRate } from './hamali.js';
import { calculateMonthlyElapsedCycles, calculateRentAmount, resolveMonthlyCycleBoundaryDates } from './pricing.js';

// Automatic prices preserve dated storage. The current bag lifecycle supplies dispatch labour.
function subscriptionPrice(rate: number, boundary: number, dispatch: number): number {
  return boundary === dispatch ? rate : Number((deriveNetStorageRate(rate, boundary) + dispatch).toFixed(2));
}

export function resolveInitialSubscriptionRates(
  grn: { date: Date | string; hamaliRate?: number | null; smallBagPrice?: number | null; bigBagPrice?: number | null; bagPrice?: number | null },
  doc: RateVersionSnapshot | null | undefined, dispatch: number | null | undefined, inclusive = true,
) {
  const version = resolveCommodityRateAtDate(doc, grn.date);
  const labour = dispatch ?? grn.hamaliRate ?? version?.hamaliRate ?? 0;
  const boundary = version?.hamaliRate ?? grn.hamaliRate ?? labour;
  const price = (rate?: number) => rate == null || !inclusive ? rate : subscriptionPrice(rate, boundary, labour);
  const small = grn.smallBagPrice ?? grn.bagPrice ?? price(version?.smallRate);
  const big = grn.bigBagPrice ?? grn.bagPrice ?? price(version?.bigRate);
  return small == null || big == null ? undefined : { small, big };
}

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
  /** Optional calendar-year rate overrides (gross inclusive) keyed by 4-digit year. */
  yearlyMonthlyRatesByYear?: Record<string, number>;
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
    const version = absIdx > 0 && input.monthlyRateDoc && boundaryDate
      ? resolveCommodityRateAtDate(input.monthlyRateDoc, boundaryDate)
      : null;
    const isHybrid = input.bagType === 'Hybrid' || isHybridBagCategory(input.bagCategory);
    const resolved = isHybrid ? null : version;
    const calYear = boundaryDate ? String(toKolkataDateParts(boundaryDate)?.year ?? '') : '';
    const hybridYearRate = isHybrid && calYear ? input.yearlyMonthlyRatesByYear?.[calYear] : undefined;
    const rawSmall = resolved ? resolved.smallRate : (hybridYearRate ?? input.cycle0Rates.small);
    const rawBig = resolved ? (resolved.bigRate ?? resolved.smallRate) : (hybridYearRate ?? input.cycle0Rates.big);
    const rawSingle = resolved
      ? (input.bagType === 'B' ? (resolved.bigRate ?? resolved.smallRate) : resolved.smallRate)
      : (hybridYearRate ?? input.cycle0Rates.single ?? (input.bagType === 'B' ? input.cycle0Rates.big : input.cycle0Rates.small));
    const effHamali = version?.hamaliRate ?? (hamaliEnabled ? input.hamaliRate ?? 0 : 0);
    const dispatch = isFirstEligible ? (input.hamaliRate ?? effHamali) : 0;
    const price = (rate: number) => isInclusive && (hamaliEnabled || effHamali > 0) ? subscriptionPrice(rate, effHamali, dispatch) : rate;
    const smallRate = price(rawSmall);
    const bigRate = price(rawBig);
    const singleRate = price(rawSingle);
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

/** The first three months form a single subscription. Only finished extra months are collectible. */
export function completedThreeMonthStorage(
  input: CalculateBoundaryMonthlyInput & { inwardDate: Date | string; deliveryDate: Date | string;
    completedRentThrough?: Date | string | null; seasonalRates: { small: number; big: number } },
): number {
  const elapsed = calculateMonthlyElapsedCycles(input.inwardDate, input.deliveryDate) - 1;
  if (elapsed < 3) return 0;
  const prior = resolveCompletedMonthlyPreRepackCycles(input.inwardDate, input.completedRentThrough);
  const startCycleIndex = Math.max(3, prior);
  const base = prior >= 3 ? 0 :
    input.smallBags * deriveNetStorageRate(input.seasonalRates.small, input.hamaliRate ?? 0) +
    input.bigBags * deriveNetStorageRate(input.seasonalRates.big, input.hamaliRate ?? 0);
  const extra = calculateBoundaryMonthlySubscription({
    ...input, startCycleIndex, cycleCountOverride: Math.max(0, elapsed - startCycleIndex), hamaliAlreadySettled: true,
  });
  return Number((base + extra.totalRent).toFixed(2));
}
