import {
  isHybridBagCategory,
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
  summary: GrnInventorySummary;
  bagType: BagType;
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
    summary, bagType, rentType, bagCategory, withdrawal, smallBagPrice, bigBagPrice, bagPrice,
    inwardDate, deliveryDate, seasonalRates, monthlyRates,
  } = params;

  const availableTotal = summary.availableSmallBags + summary.availableBigBags;
  const isSegregated = summary.availableSmallBags > 0 && summary.availableBigBags > 0;
  const isHybrid = bagCategory
    ? isHybridBagCategory(bagCategory)
    : (bagType === 'Hybrid' || isHybridBagCategory(bagType));
  const isCombinedPool = bagType === 'S/B' && !isSegregated;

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

  return {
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
