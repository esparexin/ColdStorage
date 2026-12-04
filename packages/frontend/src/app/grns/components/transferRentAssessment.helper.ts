import {
  calculateHamaliAmount,
  isHybridBagCategory,
  resolveCommodityHamaliRate,
  resolveEffectiveHamaliRate,
  resolveInclusiveBillingBreakdown,
  resolveTotalRentObligation,
  resolveUncompletedPeriodKeys,
  type Commodity,
  type Grn,
  type OutwardBagCategory,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { deriveLivePeriodLabel } from '../../deliveries/components/outwardRentBreakdown.helper';
import { computeOutwardRentCharge } from '../../deliveries/hooks/deliveryRent.helper';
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
  const excludePeriodKeys = currentGrn.date ? resolveUncompletedPeriodKeys(currentGrn.date, movementDate) : [];
  const livePeriodLabel = deriveLivePeriodLabel(movementDate, excludePeriodKeys);

  const calculatedRent = p.assessedRent !== undefined ? p.assessedRent : computeOutwardRentCharge({
    rentType: currentGrn.rentType,
    bagCategory: (sourceBagCategory || 'S/B') as OutwardBagCategory,
    smallBags,
    bigBags,
    quantity: isHybrid ? smallBags : undefined,
    manualBagPrice: typeof sourceBagPrice === 'number' && sourceBagPrice > 0 ? sourceBagPrice : undefined,
    seasonalBagPrice: typeof p.sourceSeasonalBagPrice === 'number' && p.sourceSeasonalBagPrice > 0 ? p.sourceSeasonalBagPrice : undefined,
    monthlyBagPrice: typeof p.sourceMonthlyBagPrice === 'number' && p.sourceMonthlyBagPrice > 0 ? p.sourceMonthlyBagPrice : undefined,
    inwardDate: currentGrn.date,
    deliveryDate: movementDate,
    smallBagPrice: currentGrn.smallBagPrice ?? resolvedRates.seasonalRates.small,
    bigBagPrice: currentGrn.bigBagPrice ?? resolvedRates.seasonalRates.big,
    bagPrice: currentGrn.bagPrice,
    monthlySmallBagPrice: resolvedRates.monthlyRates.small,
    monthlyBigBagPrice: resolvedRates.monthlyRates.big,
    excludePeriodKeys,
  });

  const totalRent = p.assessedRent ?? calculatedRent;
  const hamaliCharge = typeof currentGrn.hamaliAmount === 'number' && currentGrn.hamaliAmount >= 0
    ? currentGrn.hamaliAmount
    : (typeof p.hamaliRate === 'number' && p.hamaliRate > 0 ? calculateHamaliAmount(currentGrn.bags, p.hamaliRate) : 0);
  const billing = resolveInclusiveBillingBreakdown({
    grossRentTotal: totalRent,
    bags: 1,
    hamaliRate: hamaliCharge,
    hasBilledStoragePeriod: totalRent > 0,
  });
  const totalObligation = billing.totalAmount;
  const totalPaid = p.totalPaid ?? 0;
  const balance = p.outstandingBalance !== undefined ? p.outstandingBalance : Math.max(0, totalObligation - totalPaid);
  const inwardDateStr = currentGrn.date ? new Date(currentGrn.date).toISOString().slice(0, 10) : '—';

  const positiveSourceBagPrice = typeof sourceBagPrice === 'number' && sourceBagPrice > 0 ? sourceBagPrice : undefined;
  const bagPrice = isHybrid ? (positiveSourceBagPrice ?? currentGrn.bagPrice) : undefined;
  const seasonalBagPrice = isHybrid
    ? (typeof p.sourceSeasonalBagPrice === 'number' && p.sourceSeasonalBagPrice > 0
      ? p.sourceSeasonalBagPrice
      : (positiveSourceBagPrice ?? currentGrn.bagPrice ?? currentGrn.smallBagPrice
        ?? (resolvedRates.seasonalRates.small > 0 ? resolvedRates.seasonalRates.small : undefined)))
    : undefined;
  const monthlyBagPrice = isHybrid
    ? (typeof p.sourceMonthlyBagPrice === 'number' && p.sourceMonthlyBagPrice > 0
      ? p.sourceMonthlyBagPrice
      : (positiveSourceBagPrice ?? currentGrn.bagPrice
        ?? (resolvedRates.monthlyRates.small > 0 ? resolvedRates.monthlyRates.small : undefined)))
    : undefined;

  return {
    isHybrid, smallBags, bigBags, resolvedRates, excludePeriodKeys, livePeriodLabel,
    totalRent, totalObligation, balance, inwardDateStr, bagPrice, seasonalBagPrice, monthlyBagPrice,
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
  const effectiveObligation = resolveTotalRentObligation({
    rentType: currentGrn.rentType,
    rentAmount: rentCalc.netStorageRent,
    outwardRentCharges: rentSummary?.outwardRentCharges ?? 0,
    extensionAmounts: rentSummary?.extensions?.map((e) => e.finalAmount),
    hamaliShare: rentCalc.hamaliAmount,
    remainingBags: currentGrn.closingBags ?? currentGrn.bags,
    totalBags: currentGrn.bags,
  });
  const effectiveDue = Math.max(0, effectiveObligation - totalPaid);
  const isUnbilled = totalPaid === 0 && effectiveDue === 0 && pendingAmount === 0 && (rentSummary?.rentAmount ?? 0) === 0;

  return {
    effectiveHamaliRate,
    currentCommodityHamaliRate,
    assessedRent: rentCalc.totalRent,
    hamaliAmount: rentCalc.hamaliAmount,
    totalPaid,
    pendingAmount,
    effectiveDue,
    isUnbilled,
  };
}
