import { z } from 'zod';
import { type BagType, isHybridBagCategory, canCalculateAuthoritativeRent } from './bags.js';
import type { RentType } from './grn-rent.js';
import { calculateHamaliAmount, deriveNetStorageRate, validateSubscriptionRateAboveHamali } from './hamali.js';

/** Monthly S/B uses elapsed months. Hybrid uses the final price once. */
export const bagPriceSchema = z
  .number({ invalid_type_error: 'Bag price must be a number' })
  .positive('Bag price must be greater than zero')
  .max(100000, 'Bag price cannot exceed ₹100,000');

export type BagPrice = z.infer<typeof bagPriceSchema>;
type HybridStock = { activeMovementId?: string | null; bagType?: string | null; bagPrice?: number | null };

export function resolveHybridPrice(stock?: HybridStock | null, entered?: number | null) {
  const fromStock = Boolean(stock?.activeMovementId && isHybridBagCategory(stock.bagType));
  return { fromStock, price: fromStock ? stock?.bagPrice : entered };
}

export function hybridPriceError(price: unknown, hamaliRate?: number | null) {
  const result = bagPriceSchema.multipleOf(0.01).safeParse(price);
  if (!result.success) return 'Please enter a valid price per bag';
  return validateSubscriptionRateAboveHamali(result.data, hamaliRate, 'Hybrid price');
}

export function hybridReleaseAmount(bags: number, price: number, settledHamali?: number | null) {
  const rate = settledHamali ? deriveNetStorageRate(price, settledHamali) : price;
  return Number((bags * rate).toFixed(2));
}

export interface CanonicalBagRate { small: number; big: number; }

/** Canonical reference rates for Small and Big bags under Seasonal and Monthly rent types. */
export const CANONICAL_BAG_RATES: Record<RentType, CanonicalBagRate> = {
  Seasonal: { small: 10, big: 15 }, Seasonal_3M: { small: 10, big: 15 }, Monthly: { small: 10, big: 15 },
};

export interface OutwardRateOverride { smallBagPrice?: number | null; bigBagPrice?: number | null; bagPrice?: number | null; }
/** Outward effective rates SSOT: GRN agreed rates override canonical; charge and display share this. */
export function resolveOutwardRates(rentType: RentType, o?: OutwardRateOverride | null): CanonicalBagRate {
  const r = CANONICAL_BAG_RATES[rentType] ?? { small: 10, big: 15 };
  return { small: o?.smallBagPrice ?? o?.bagPrice ?? r.small, big: o?.bigBagPrice ?? o?.bagPrice ?? r.big };
}

export * from './discriminated-pricing.js';

export interface RentalCalculationInput {
  rentType: RentType;
  bags: number;
  bagType?: BagType | null;
  bagCategory?: string | null;
  bagPrice?: number | null;
  smallBags?: number | null;
  bigBags?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  rentMonths?: number | null;
  rentAmount?: number | null;
}

/** Authoritative rent calculation: Seasonal ignores `rentMonths` (whole-season total). */
export function calculateRentAmount(input: RentalCalculationInput): number {
  const isSeasonal = input.rentType === 'Seasonal' || input.rentType === 'Seasonal_3M';
  const months = isSeasonal ? 1 : Math.max(1, input.rentMonths ?? 1);

  if (input.bagType === 'Hybrid' || isHybridBagCategory(input.bagCategory)) {
    const hybridRate = input.bagPrice ?? 0;
    if (typeof hybridRate === 'number' && hybridRate > 0) {
      return hybridReleaseAmount(input.bags, hybridRate);
    }
    return Number((input.rentAmount ?? 0).toFixed(2));
  }

  const sRate = input.smallBagPrice ?? input.bagPrice ?? 0;
  const bRate = input.bigBagPrice ?? input.bagPrice ?? 0;
  const hasDiffRates = (input.smallBagPrice != null || input.bigBagPrice != null) && sRate !== bRate;

  if (input.bagType === 'S') {
    const rate = sRate > 0 ? sRate : bRate;
    if (rate > 0) return Number((input.bags * rate * months).toFixed(2));
  }
  if (input.bagType === 'B') {
    const rate = bRate > 0 ? bRate : sRate;
    if (rate > 0) return Number((input.bags * rate * months).toFixed(2));
  }

  const isSb = input.bagType === 'S+B' || input.bagType === 'S/B' || input.bagType == null || input.smallBags != null || input.bigBags != null;

  if (hasDiffRates) {
    const canCalc = canCalculateAuthoritativeRent({
      bagType: input.bagType, bags: input.bags,
      smallBags: input.smallBags, bigBags: input.bigBags,
      bagPrice: input.bagPrice, smallBagPrice: input.smallBagPrice, bigBagPrice: input.bigBagPrice,
    });
    if (!canCalc.canCalculate) {
      // Differential rates require confirmed composition; unverified composition cannot produce an authoritative amount
      return Number((input.rentAmount ?? 0).toFixed(2));
    }
    const sCount = input.smallBags ?? 0;
    const bCount = input.bigBags ?? 0;
    return Number(((sCount * sRate + bCount * bRate) * months).toFixed(2));
  }

  // Equal rates or flat per-bag rate across S/B
  if (isSb) {
    const hasSplit = (input.smallBags != null || input.bigBags != null) &&
      (input.smallBags ?? 0) + (input.bigBags ?? 0) === input.bags;
    if (hasSplit) {
      const sCount = input.smallBags ?? 0;
      const bCount = input.bigBags ?? 0;
      if (sRate > 0 || bRate > 0) {
        return Number(((sCount * sRate + bCount * bRate) * months).toFixed(2));
      }
    }
    const rate = sRate > 0 ? sRate : bRate;
    if (rate > 0) return Number((input.bags * rate * months).toFixed(2));
  }

  if (typeof input.bagPrice === 'number' && input.bagPrice > 0) {
    return Number((input.bags * input.bagPrice * months).toFixed(2));
  }
  return Number((input.rentAmount ?? 0).toFixed(2));
}

/** Seasonal renewal under the same GRN: Applicable Bags × Seasonal Rate. */
export function calculateSeasonalRenewal(input: RentalCalculationInput): number {
  return calculateRentAmount({ ...input, rentType: 'Seasonal' });
}

/** Split a bundled agreement at the rate boundary. Hamali is metadata until physical release. */
export function calculateNetRentAmount(
  input: RentalCalculationInput,
  hamaliRate?: number | null,
): { grossRent: number; netStorageRent: number; hamaliAmount: number } {
  const grossRent = calculateRentAmount(input);
  const cycles = input.rentType === 'Monthly' ? Math.max(1, input.rentMonths ?? 1) : 1;
  const totalBags = input.bags > 0 ? input.bags : (input.smallBags ?? 0) + (input.bigBags ?? 0);
  const hasHamali = typeof hamaliRate === 'number' && Number.isFinite(hamaliRate) && hamaliRate > 0;
  const hamali = hasHamali ? calculateHamaliAmount(totalBags, hamaliRate) : 0;
  const netStorageRent = Number(Math.max(0, grossRent - hamali * cycles).toFixed(2));
  return {
    grossRent,
    netStorageRent,
    hamaliAmount: Math.min(grossRent, hamali),
  };
}

/** Derives the effective per-bag rate from an obligation. */
export function deriveBagPrice(input: {
  rentType: RentType;
  bags: number;
  bagPrice?: number | null;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  rentMonths?: number | null;
  rentAmount?: number | null;
}): number | null {
  if (typeof input.bagPrice === 'number' && input.bagPrice > 0) return input.bagPrice;
  if (typeof input.rentAmount === 'number' && input.bags > 0) {
    if (input.rentType === 'Seasonal' || input.rentType === 'Seasonal_3M') return Number((input.rentAmount / input.bags).toFixed(2));
    const months = Math.max(1, input.rentMonths ?? 1);
    return Number((input.rentAmount / (input.bags * months)).toFixed(2));
  }
  if (typeof input.smallBagPrice === 'number' && input.smallBagPrice > 0 && typeof input.bigBagPrice === 'number' && input.bigBagPrice > 0 && input.smallBagPrice === input.bigBagPrice) return input.smallBagPrice;
  return (typeof input.smallBagPrice === 'number' && input.smallBagPrice > 0) ? input.smallBagPrice : (typeof input.bigBagPrice === 'number' && input.bigBagPrice > 0 ? input.bigBagPrice : null);
}

/** Billing cycle label: Seasonal is fixed; Monthly is the day-of-month cycle. */
export function deriveBillingCycle(inwardDate: Date, rentType: RentType, asOfDate: Date = new Date()): string {
  if (rentType === 'Seasonal') return 'Season total (Mar–Dec)';
  if (rentType === 'Seasonal_3M') return 'Season total (3 Months)';
  const inDate = new Date(inwardDate);
  const now = new Date(asOfDate);
  const day = inDate.getDate();

  let cycleStartYear = now.getFullYear();
  let cycleStartMonth = now.getMonth();
  if (now.getDate() < day) cycleStartMonth -= 1;

  const cycleStart = new Date(cycleStartYear, cycleStartMonth, day);
  const nextMonth = new Date(cycleStartYear, cycleStartMonth + 1, day);
  const cycleEnd = new Date(nextMonth.getTime() - 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return `${fmt(cycleStart)} – ${fmt(cycleEnd)}`;
}

/** Authoritative elapsed monthly billing cycle calculation (1-day storage = full month minimum). */
export function calculateMonthlyElapsedCycles(inwardDate: Date | string, outwardDate: Date | string = new Date()): number {
  const inD = new Date(inwardDate);
  const outD = new Date(outwardDate);
  const inTime = new Date(inD.getFullYear(), inD.getMonth(), inD.getDate()).getTime();
  const outTime = new Date(outD.getFullYear(), outD.getMonth(), outD.getDate()).getTime();
  if (outTime <= inTime) return 1;

  const anchorDay = inD.getDate();
  let cycles = 1;
  while (true) {
    const targetMonthIndex = inD.getMonth() + cycles;
    const targetYear = inD.getFullYear() + Math.floor(targetMonthIndex / 12);
    const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
    const maxDays = new Date(targetYear, targetMonth + 1, 0).getDate();
    const cycleDay = Math.min(anchorDay, maxDays);
    const nextCycleStart = new Date(targetYear, targetMonth, cycleDay).getTime();
    if (outTime >= nextCycleStart) cycles++;
    else break;
  }
  return Math.max(1, cycles);
}

/** Additional billable months for 3-month seasonal storage (N - 3, min 0). */
export function calculate3MAdditionalMonths(inwardDate: Date | string, deliveryDate: Date | string = new Date()): number {
  return Math.max(0, calculateMonthlyElapsedCycles(inwardDate, deliveryDate) - 3);
}

/** Start boundaries for each elapsed Monthly cycle (index 0 = intake, index c >= 1 = cycle renewal). */
export function resolveMonthlyCycleBoundaryDates(inwardDate: Date | string, outwardDate: Date | string = new Date()): Date[] {
  const inD = new Date(inwardDate);
  const count = calculateMonthlyElapsedCycles(inwardDate, outwardDate);
  const boundaries: Date[] = [inD];
  const anchorDay = inD.getDate();
  for (let c = 1; c < count; c += 1) {
    const mIdx = inD.getMonth() + c;
    const yr = inD.getFullYear() + Math.floor(mIdx / 12);
    const mo = ((mIdx % 12) + 12) % 12;
    boundaries.push(new Date(yr, mo, Math.min(anchorDay, new Date(yr, mo + 1, 0).getDate())));
  }
  return boundaries;
}

/** Sums 1-month charges across cycle-specific effective rates (Monthly renewals). */
export function calculateMultiRateMonthlyRent(input: {
  bagType?: BagType; bagCategory?: string | null; smallBags: number; bigBags: number; totalBags: number;
  cycleRates: Array<{ smallRate?: number | null; bigRate?: number | null; bagPrice?: number | null }>;
}): number {
  const total = input.cycleRates.reduce((sum, rate) => sum + calculateRentAmount({
    rentType: 'Monthly', bags: input.totalBags, bagType: input.bagType, bagCategory: input.bagCategory,
    smallBags: input.smallBags, bigBags: input.bigBags,
    smallBagPrice: rate.smallRate ?? undefined, bigBagPrice: rate.bigRate ?? undefined,
    bagPrice: rate.bagPrice ?? undefined, rentMonths: 1,
  }), 0);
  return Number(total.toFixed(2));
}

export {
  calculateMonthlyOccupancy,
  type MovementSnapshot,
  type OccupancyCalculationInput,
} from './monthly-occupancy.js';


