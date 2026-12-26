import {
  resolveSeasonalElapsedPeriods, resolvePhysicalOutward, calculateBoundaryMonthlySubscription, formatSideAvailabilityText,
  isHybridBagCategory,
  isUnclassifiedCombinedPool,
  resolveOutwardRates,
  shouldEvaluateSeasonalBreakdown,
  type BagType,
  type GrnInventorySummary,
  type OutwardBagCategory,
  type RentType,
} from '@cold-storage/contracts';
import { clampBagAllocation } from '../hooks/eligibleGrn.helper';
import type { GrnWithdrawal } from '../types';

export function deriveBagCompositionState(params: {
  periodRatesByKey?: Record<string, { small: number; big: number }>;
  monthlyPricing?: import('./outwardRentBreakdown.helper').MonthlyBreakdownPricing;
  hamaliRate?: number | null;
  summary: GrnInventorySummary;
  bagType: BagType;
  isCompositionVerified?: boolean | null;
  rentType: RentType;
  bagCategory?: OutwardBagCategory;
  withdrawal: GrnWithdrawal;
  smallBagPrice?: number | null;
  bigBagPrice?: number | null;
  bagPrice?: number | null;
  inwardDate?: Date | string | null;
  deliveryDate?: Date | string | null;
  seasonalRates?: { small: number; big: number } | null;
  monthlyRates?: { small: number; big: number } | null;
}) {
  const {
    summary, bagType, isCompositionVerified, rentType, bagCategory, withdrawal, smallBagPrice, bigBagPrice, bagPrice,
    inwardDate, deliveryDate, seasonalRates, monthlyRates,
  } = params;

  const availableTotal = summary.availableSmallBags + summary.availableBigBags;
  const isHybrid = bagCategory
    ? isHybridBagCategory(bagCategory)
    : (bagType === 'Hybrid' || isHybridBagCategory(bagType));
  const isCombinedPool = isUnclassifiedCombinedPool({
    bagType,
    isCompositionVerified,
    availableSmallBags: summary.availableSmallBags,
    availableBigBags: summary.availableBigBags,
  });

  const smallQty = typeof withdrawal.smallBags === 'number' ? withdrawal.smallBags : 0;
  const bigQty = typeof withdrawal.bigBags === 'number' ? withdrawal.bigBags : 0;
  const hybridQty = typeof withdrawal.quantity === 'number' ? withdrawal.quantity : 0;
  const currentTotalWithdrawn = isHybrid ? hybridQty : smallQty + bigQty;
  const remainingStock = Math.max(0, availableTotal - currentTotalWithdrawn);

  const maxAllowedSmall = isCombinedPool
    ? Math.max(0, availableTotal - bigQty)
    : Math.min(summary.availableSmallBags, Math.max(0, availableTotal - bigQty));
  const maxAllowedBig = isCombinedPool
    ? Math.max(0, availableTotal - smallQty)
    : Math.min(summary.availableBigBags, Math.max(0, availableTotal - smallQty));

  const isSeasonalTransitioned = shouldEvaluateSeasonalBreakdown({
    rentType,
    inwardDate,
    deliveryDate,
    hasSeasonalRates: Boolean(seasonalRates?.small || seasonalRates?.big),
  });
  const rates = resolveOutwardRates(rentType, { smallBagPrice, bigBagPrice, bagPrice });
  const hasExplicitRates = smallBagPrice != null || bigBagPrice != null || bagPrice != null;
  const effectiveSeasonalRates = isSeasonalTransitioned && seasonalRates ? seasonalRates : rates;
  const effectiveMonthlyRates =
    rentType === 'Monthly' && isSeasonalTransitioned && hasExplicitRates ? rates : (monthlyRates ?? rates);

  const start = params.monthlyPricing?.startCycleIndex ?? 0;
  const cycle = !isHybrid && inwardDate && deliveryDate && params.monthlyPricing?.monthlyRateDoc
    && (rentType === 'Monthly' || rentType === 'Seasonal_3M')
    ? calculateBoundaryMonthlySubscription({
        ...params.monthlyPricing, firstEligibleCycleIndex: start, inwardDate, deliveryDate,
        startCycleIndex: rentType === 'Seasonal_3M' ? Math.max(3, start) : start,
        cycle0Rates: effectiveMonthlyRates, hamaliRate: params.hamaliRate,
        bagType: 'S/B', totalBags: availableTotal, smallBags: summary.availableSmallBags, bigBags: summary.availableBigBags,
      }).cycles.at(-1) : undefined;

  const periods = params.periodRatesByKey && inwardDate && deliveryDate ? resolveSeasonalElapsedPeriods(inwardDate, deliveryDate) : [];
  const calendar = periods.length ? params.periodRatesByKey?.[periods[periods.length - 1].key] : undefined;
  const display = calendar ?? (cycle ? { small: cycle.smallRate, big: cycle.bigRate } : effectiveSeasonalRates);
  const pricing = params.monthlyPricing;
  const displayRate = (gross: number) => pricing?.configuredHamali == null || pricing.settled || periods.length > 1 || (!calendar && cycle && cycle.cycleIndex !== start)
    ? gross : resolvePhysicalOutward({ gross, bags: 1, subscriptionHamali: params.hamaliRate ?? 0, configuredHamali: pricing.configuredHamali }).totalAmount;
  return {
    displayRates: { small: displayRate(display.small), big: displayRate(display.big) },
    availableTotal,
    isHybrid,
    isCombinedPool,
    smallQty,
    bigQty,
    hybridQty,
    remainingStock,
    maxAllowedSmall,
    maxAllowedBig,
    isSeasonalTransitioned,
    effectiveSeasonalRates,
    effectiveMonthlyRates,
  };
}

export function applyClampedSideInput(
  rawValue: string,
  otherCount: number,
  availableTotal: number,
  ceiling: number | undefined,
  onChange: (value: number | '') => void,
): void {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    onChange('');
    return;
  }
  const parsed = parseInt(trimmed, 10);
  if (!isNaN(parsed) && parsed >= 0) {
    onChange(clampBagAllocation(parsed, otherCount, availableTotal, ceiling));
  }
}

export function applyClampedTotalInput(
  rawValue: string,
  availableTotal: number,
  onChange?: (value: number | '') => void,
): void {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    onChange?.('');
    return;
  }
  const parsed = parseInt(trimmed, 10);
  if (!isNaN(parsed) && parsed >= 0) {
    onChange?.(Math.min(availableTotal, parsed));
  }
}

export function deriveStandardSbRateLabels(params: {
  rentType: RentType;
  rates: { small: number; big: number };
  summary: Pick<GrnInventorySummary, 'availableSmallBags' | 'availableBigBags'>;
  isCombinedPool: boolean;
}): { smallRateLabel: string; bigRateLabel: string } {
  const prefix = params.rentType === 'Monthly' ? 'Monthly Rate: ' : 'Rate: ';
  const suffix = params.rentType === 'Monthly' ? '/mo' : '';
  return {
    smallRateLabel: `${prefix}₹${params.rates.small}/bag${suffix}${formatSideAvailabilityText(params.isCombinedPool, params.summary.availableSmallBags)}`,
    bigRateLabel: `${prefix}₹${params.rates.big}/bag${suffix}${formatSideAvailabilityText(params.isCombinedPool, params.summary.availableBigBags)}`,
  };
}
