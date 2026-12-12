import {
  calculateRentAmount,
  calculateHamaliAmount,
  resolveInclusiveNetStorageRent,
  isEligibleCurrentLiveSubscriptionGrn,
  isHybridBagCategory,
  resolveEffectiveHamaliRate,
  resolveMergeExcludedPeriodKeys,
  resolveSeasonalElapsedPeriods,
  resolveUncompletedPeriodKeys,
  type Commodity,
  type Grn,
  type OutwardBagCategory,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { computeOutwardRentCharge } from '../../deliveries/hooks/deliveryRent.helper';
import { resolveTransferRates } from './transferRentRates.helper';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { deriveMergeRentAssessment, type DerivedMergeRentAssessment } from './mergeRentObligation.helper';
export { deriveMergeRentAssessment, type DerivedMergeRentAssessment };

export interface MergeSourceRentCalculation {
  isHybrid: boolean;
  bagTypeLabel: 'Hybrid' | 'S/B';
  smallBags: number;
  bigBags: number;
  totalBags: number;
  totalRent: number;
  netStorageRent: number;
  hamaliRate: number;
  hamaliAmount: number;
  totalAmountToPay: number;
  isConfirmed: boolean;
  bagCountLabel: string;
  excludePeriodKeys?: string[];
}

export function calculateMergeSourceRentSummary(params: {
  source: Grn;
  confirmation?: BagConfirmationValue | null;
  movementDate: string;
  commodityHamaliRate?: number;
  targetGrnDate?: Date | string | null;
  summary?: RentSummaryDto | null;
  commodity?: Pick<Commodity, 'rates'> | null;
  resetRentState?: boolean;
  isTargetGrn?: boolean;
  isTransfer?: boolean;
}): MergeSourceRentCalculation {
  const {
    source, confirmation, movementDate, commodityHamaliRate = 0,
    targetGrnDate, summary, commodity, resetRentState = false,
    isTargetGrn = false, isTransfer = false,
  } = params;

  const sourceBags = source.closingBags ?? source.bags;

  const isHybrid = confirmation?.category === 'Hybrid' || isHybridBagCategory(source.bagType) || isHybridBagCategory(confirmation?.category);
  const hasChoice = (typeof confirmation?.smallBags === 'number' && typeof confirmation?.bigBags === 'number') ||
    (typeof confirmation?.smallBags === 'number' && confirmation.smallBags === sourceBags) ||
    (typeof confirmation?.bigBags === 'number' && confirmation.bigBags === sourceBags);
  const isConfirmed = isHybrid || hasChoice || Boolean(source.isCompositionVerified);

  const confirmedSmall = typeof confirmation?.smallBags === 'number' ? confirmation.smallBags
    : (typeof confirmation?.bigBags === 'number' && confirmation.bigBags === sourceBags ? 0 : (source.smallBags ?? sourceBags));
  const confirmedBig = typeof confirmation?.bigBags === 'number' ? confirmation.bigBags
    : (typeof confirmation?.smallBags === 'number' && confirmation.smallBags === sourceBags ? 0 : (source.bigBags ?? 0));

  const smallBags = isHybrid ? sourceBags : confirmedSmall;
  const bigBags = isHybrid ? 0 : confirmedBig;
  const bagCategory = (isHybrid ? 'Hybrid' : (confirmation?.category || 'S/B')) as OutwardBagCategory;

  const excludePeriodKeys = source.date
    ? (isTargetGrn || isTransfer
        ? resolveUncompletedPeriodKeys(source.date, movementDate)
        : (targetGrnDate
            ? resolveMergeExcludedPeriodKeys({ inwardDate: source.date, movementDate, targetGrnDate })
            : []))
    : [];

  const elapsed = source.date ? resolveSeasonalElapsedPeriods(source.date, movementDate) : [];
  const completedPeriods = elapsed.filter((p) => !excludePeriodKeys.includes(p.key));
  const hasCompletedPeriods = completedPeriods.length > 0;

  const isLiveSubTarget = isTargetGrn && isEligibleCurrentLiveSubscriptionGrn({
    inwardDate: source.date,
    asOfDate: movementDate,
    rentType: source.rentType,
  });

  const manualBagPrice = typeof confirmation?.bagPrice === 'number' && confirmation.bagPrice > 0 ? confirmation.bagPrice : source.bagPrice;
  const seasonalBagPrice = typeof confirmation?.seasonalBagPrice === 'number' && confirmation.seasonalBagPrice > 0 ? confirmation.seasonalBagPrice : undefined;
  const monthlyBagPrice = typeof confirmation?.monthlyBagPrice === 'number' && confirmation.monthlyBagPrice > 0 ? confirmation.monthlyBagPrice : undefined;

  const { seasonalRates, monthlyRates } = resolveTransferRates(source, commodity);
  const effectiveHamaliRate = resolveEffectiveHamaliRate(
    source.hamaliRate,
    commodityHamaliRate > 0 ? { isHamaliApplicable: true, hamaliRate: commodityHamaliRate } : null,
  );

  let calculatedRent = 0;
  if (isConfirmed && !(isLiveSubTarget && !hasCompletedPeriods)) {
    calculatedRent = computeOutwardRentCharge({
      rentType: source.rentType,
      bagCategory,
      smallBags,
      bigBags,
      quantity: isHybrid ? sourceBags : undefined,
      manualBagPrice: typeof manualBagPrice === 'number' ? manualBagPrice : undefined,
      seasonalBagPrice,
      monthlyBagPrice,
      inwardDate: source.date,
      deliveryDate: movementDate,
      smallBagPrice: source.smallBagPrice ?? seasonalRates.small,
      bigBagPrice: source.bigBagPrice ?? seasonalRates.big,
      monthlySmallBagPrice: monthlyRates.small,
      monthlyBigBagPrice: monthlyRates.big,
      bagPrice: source.bagPrice,
      excludePeriodKeys,
      hamaliRate: effectiveHamaliRate,
      // Select storage rates from the first period. This preview never settles a handling charge.
      hamaliAlreadySettled: !isTransfer,
    });
  }

  const { historicalObligation } = deriveMergeRentAssessment({
    source,
    summary,
    calculatedRent,
  });

  const storedRent = summary?.rentAmount ?? source.rentAmount ?? 0;
  const hasManualRateOverride = (typeof confirmation?.bagPrice === 'number' && confirmation.bagPrice > 0) ||
    (typeof confirmation?.seasonalBagPrice === 'number' && confirmation.seasonalBagPrice > 0) ||
    (typeof confirmation?.monthlyBagPrice === 'number' && confirmation.monthlyBagPrice > 0);

  let totalRent: number;
  if (isLiveSubTarget && !hasCompletedPeriods) {
    totalRent = 0;
  } else if (!hasCompletedPeriods) {
    totalRent = isTransfer && storedRent > 0 ? storedRent : 0;
  } else if (resetRentState || hasManualRateOverride) {
    totalRent = calculatedRent;
  } else if (storedRent > 0) {
    // A single-period GRN can store the agreed inclusive quote. It is not a second rent floor.
    const matchesQuote = !isTransfer && calculatedRent > 0 && storedRent > calculatedRent &&
      source.rentType === 'Seasonal' && completedPeriods.length === 1 &&
      completedPeriods[0].period === 'SEASON' && storedRent === calculateRentAmount({
        rentType: source.rentType, bags: sourceBags, bagType: isHybrid ? 'Hybrid' : 'S/B',
        bagPrice: source.bagPrice, smallBags, bigBags,
        smallBagPrice: seasonalRates.small, bigBagPrice: seasonalRates.big,
      });
    totalRent = matchesQuote ? calculatedRent : Math.max(storedRent, calculatedRent);
  } else {
    totalRent = calculatedRent > 0 ? calculatedRent : (historicalObligation > 0 ? historicalObligation : 0);
  }

  // Transfer shares this helper but retains its existing inclusive assessment.
  let netStorageRent = totalRent;
  if (isTransfer && calculatedRent > 0 && (resetRentState || hasManualRateOverride || storedRent <= calculatedRent)) {
    const share = typeof source.hamaliAmount === 'number' && source.hamaliAmount >= 0
      ? source.hamaliAmount : calculateHamaliAmount(source.bags, effectiveHamaliRate);
    netStorageRent = resolveInclusiveNetStorageRent(totalRent, share, true);
  }

  let bagCountLabel = `${sourceBags} Bags`;
  if (!isHybrid) {
    if (!isConfirmed) bagCountLabel = 'Pending Split';
    else if (smallBags > 0 && bigBags > 0) bagCountLabel = `${sourceBags} Bags (${smallBags} Small, ${bigBags} Big)`;
    else if (smallBags > 0) bagCountLabel = `${sourceBags} Bags (${smallBags} Small)`;
    else if (bigBags > 0) bagCountLabel = `${sourceBags} Bags (${bigBags} Big)`;
  }

  return {
    isHybrid,
    bagTypeLabel: isHybrid ? 'Hybrid' : 'S/B',
    smallBags,
    bigBags,
    totalBags: sourceBags,
    totalRent,
    netStorageRent,
    hamaliRate: effectiveHamaliRate,
    hamaliAmount: 0,
    totalAmountToPay: netStorageRent,
    isConfirmed,
    bagCountLabel,
    excludePeriodKeys,
  };
}

