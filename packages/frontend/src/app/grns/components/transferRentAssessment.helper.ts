import {
  isHybridBagCategory,
  resolveCommodityHamaliRate,
  resolveEffectiveGrnRentType,
  resolveEffectiveHamaliRate,
  resolveUncompletedPeriodKeys,
  settledStoragePeriods,
  type Commodity,
  type Grn,
  type OutwardBagCategory,
  type RentSummaryDto,
  type YearlyHybridRates,
} from '@cold-storage/contracts';
import { deriveLivePeriodLabel } from '../../deliveries/components/outwardRentBreakdown.helper';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { resolveTransferRates } from './transferRentRates.helper';

export interface TransferRentAssessmentInput {
  currentGrn: Grn;
  remainingBags: number;
  movementDate: string;
  sourceBagCategory: OutwardBagCategory | '';
  sourceQuantity: number | '';
  sourceBagPrice: number | '';
  sourceSeasonalBagPrice?: number | '';
  sourceMonthlyBagPrice?: number | '';
  yearlyHybridRates?: YearlyHybridRates;
  confirmedSmallBags: number | '';
  confirmedBigBags: number | '';
  totalPaid?: number;
  outstandingBalance?: number;
  assessedRent?: number;
  hamaliRate?: number | null;
  seasonalRates?: { small: number; big: number };
  monthlyRates?: { small: number; big: number };
  commodity?: Commodity | null;
}

export function computeTransferRentAssessment(p: TransferRentAssessmentInput) {
  const { currentGrn, remainingBags, movementDate, sourceBagCategory, sourceQuantity, sourceBagPrice } = p;
  const isHybrid = isHybridBagCategory(sourceBagCategory) || (!sourceBagCategory && isHybridBagCategory(currentGrn.bagType));
  const smallBags = isHybrid
    ? (typeof sourceQuantity === 'number' ? sourceQuantity : remainingBags)
    : (typeof p.confirmedSmallBags === 'number' ? p.confirmedSmallBags : currentGrn.smallBags ?? 0);
  const bigBags = isHybrid ? 0 : (typeof p.confirmedBigBags === 'number' ? p.confirmedBigBags : currentGrn.bigBags ?? 0);

  const resolvedRates = p.seasonalRates && p.monthlyRates
    ? { seasonalRates: p.seasonalRates, monthlyRates: p.monthlyRates }
    : resolveTransferRates(currentGrn, p.commodity);
  const excludePeriodKeys = currentGrn.date ? [
    ...resolveUncompletedPeriodKeys(currentGrn.date, movementDate),
    ...settledStoragePeriods(currentGrn.date, currentGrn.completedRentThrough),
  ] : [];
  const livePeriodLabel = deriveLivePeriodLabel(movementDate, excludePeriodKeys);

  const totalRent = p.assessedRent ?? calculateMergeSourceRentSummary({
    source: currentGrn, movementDate, rates: resolvedRates, commodity: p.commodity, commodityHamaliRate: p.hamaliRate ?? 0,
    confirmation: { category: sourceBagCategory || 'S/B', smallBags, bigBags, quantity: sourceQuantity,
      bagPrice: sourceBagPrice, seasonalBagPrice: p.sourceSeasonalBagPrice ?? '', monthlyBagPrice: p.sourceMonthlyBagPrice ?? '',
      yearlyHybridRates: isHybrid ? p.yearlyHybridRates : undefined },
  }).totalRent;
  const totalObligation = totalRent;
  const balance = p.outstandingBalance ?? totalRent;
  const inwardDateStr = currentGrn.date ? new Date(currentGrn.date).toISOString().slice(0, 10) : '—';

  const positiveSourceBagPrice = typeof sourceBagPrice === 'number' && sourceBagPrice > 0 ? sourceBagPrice : undefined;
  const bagPrice = isHybrid ? (positiveSourceBagPrice ?? currentGrn.bagPrice) : undefined;
  const seasonalBagPrice = isHybrid
    ? (typeof p.sourceSeasonalBagPrice === 'number' && p.sourceSeasonalBagPrice > 0
      ? p.sourceSeasonalBagPrice
      : (positiveSourceBagPrice ?? (currentGrn.bagPrice ?? undefined)))
    : undefined;
  const monthlyBagPrice = isHybrid
    ? (typeof p.sourceMonthlyBagPrice === 'number' && p.sourceMonthlyBagPrice > 0
      ? p.sourceMonthlyBagPrice
      : (positiveSourceBagPrice ?? (currentGrn.bigBagPrice ?? currentGrn.bagPrice ?? undefined)))
    : undefined;

  return {
    isHybrid, effectiveRentType: resolveEffectiveGrnRentType({ rentType: currentGrn.rentType, inwardDate: currentGrn.date, asOfDate: movementDate }),
    smallBags, bigBags, resolvedRates, excludePeriodKeys, livePeriodLabel,
    totalRent: totalObligation, totalObligation, balance, inwardDateStr, bagPrice, seasonalBagPrice, monthlyBagPrice,
  };
}

export function computeTransferTabRentState(params: {
  currentGrn: Grn;
  commodity?: Commodity;
  sourceBagCategory: OutwardBagCategory;
  remainingBags: number;
  sourceBagPrice: number | '';
  sourceSeasonalBagPrice: number | '';
  sourceMonthlyBagPrice: number | '';
  yearlyHybridRates?: YearlyHybridRates;
  confirmedSmallBags: number | '';
  confirmedBigBags: number | '';
  movementDate: string;
  rentSummary: RentSummaryDto | null;
}) {
  const { currentGrn, commodity, sourceBagCategory, remainingBags, rentSummary } = params;
  const isHybrid = isHybridBagCategory(sourceBagCategory);
  const effectiveHamaliRate = resolveEffectiveHamaliRate(currentGrn.hamaliRate, commodity);
  const currentCommodityHamaliRate = resolveCommodityHamaliRate(commodity);

  const bagConfirmation: BagConfirmationValue = {
    category: (sourceBagCategory || 'S/B') as OutwardBagCategory,
    quantity: isHybrid ? remainingBags : '',
    bagPrice: typeof params.sourceBagPrice === 'number' ? params.sourceBagPrice : '',
    seasonalBagPrice: typeof params.sourceSeasonalBagPrice === 'number' ? params.sourceSeasonalBagPrice : '',
    monthlyBagPrice: typeof params.sourceMonthlyBagPrice === 'number' ? params.sourceMonthlyBagPrice : '',
    yearlyHybridRates: isHybrid ? params.yearlyHybridRates : undefined,
    smallBags: typeof params.confirmedSmallBags === 'number' ? params.confirmedSmallBags : '',
    bigBags: typeof params.confirmedBigBags === 'number' ? params.confirmedBigBags : '',
  };

  const rentCalc = calculateMergeSourceRentSummary({
    source: currentGrn,
    confirmation: bagConfirmation,
    movementDate: params.movementDate,
    commodityHamaliRate: effectiveHamaliRate,
    summary: rentSummary,
    commodity,
    isTransfer: true,
  });

  const totalPaid = rentSummary?.totalPaid ?? 0;
  const pendingAmount = rentSummary?.remainingBalance ?? 0;
  const effectiveDue = rentCalc.totalRent;
  const isUnbilled = totalPaid === 0 && effectiveDue === 0 && pendingAmount === 0 && (rentSummary?.rentAmount ?? 0) === 0;

  return {
    effectiveHamaliRate,
    currentCommodityHamaliRate,
    assessedRent: rentCalc.netStorageRent,
    hamaliAmount: 0,
    totalPaid,
    pendingAmount,
    effectiveDue,
    isUnbilled,
  };
}
