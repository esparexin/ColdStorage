import {
  resolvePriorStockHybridAgreement, computeRepackPriorStockBill, isHybridBagCategory, resolveEffectiveGrnRentType, resolveEffectiveHamaliRate,
  resolveRepackedLockedPeriodKeys, resolveUncompletedPeriodKeys, settledStoragePeriods, toExcludedPeriodKeys,
  type Commodity,
  type Grn,
  type RentSummaryDto,
  type YearlyHybridRates,
} from '@cold-storage/contracts';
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
  seasonalRates: { small: number; big: number };
  monthlyRates: { small: number; big: number };
  hybridSeasonalPrice?: number;
  hybridMonthlyPrice?: number;
  yearlyHybridRates?: YearlyHybridRates;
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
  rates?: ReturnType<typeof resolveTransferRates>;
  isTargetGrn?: boolean;
  isTransfer?: boolean;
}): MergeSourceRentCalculation {
  const {
    source, confirmation, movementDate, commodityHamaliRate = 0,
    summary, commodity,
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
  const excludePeriodKeys = [
    ...resolveUncompletedPeriodKeys(source.date, movementDate),
    ...settledStoragePeriods(source.date, source.completedRentThrough),
    ...toExcludedPeriodKeys(summary?.extensions ?? []),
  ];
  const manualBagPrice = typeof confirmation?.bagPrice === 'number' && confirmation.bagPrice > 0 ? confirmation.bagPrice : undefined;
  const seasonalBagPrice = typeof confirmation?.seasonalBagPrice === 'number' && confirmation.seasonalBagPrice > 0 ? confirmation.seasonalBagPrice : undefined;
  const monthlyBagPrice = typeof confirmation?.monthlyBagPrice === 'number' && confirmation.monthlyBagPrice > 0 ? confirmation.monthlyBagPrice : undefined;

  const { seasonalRates, monthlyRates } = params.rates ?? resolveTransferRates(source, commodity);
  const effectiveHamaliRate = resolveEffectiveHamaliRate(
    source.hamaliRate,
    commodityHamaliRate > 0 ? { isHamaliApplicable: true, hamaliRate: commodityHamaliRate } : null,
  );

  const effectiveSourceRentType = resolveEffectiveGrnRentType({ rentType: source.rentType, inwardDate: source.date, asOfDate: movementDate });
  const { seasonalRate: seasonal, monthlyRate: monthly } = resolvePriorStockHybridAgreement(
    { ...source, rentType: effectiveSourceRentType },
    { seasonalBagPrice, monthlyBagPrice, bagPrice: manualBagPrice },
    isHybrid,
  );
  const lockedPeriodKeys = isHybrid ? resolveRepackedLockedPeriodKeys({ ...source, rentType: effectiveSourceRentType }) : undefined;
  const effSeasonalRates = isHybrid ? { small: seasonal ?? 0, big: seasonal ?? 0 } : seasonalRates;
  const effMonthlyRates = isHybrid ? { small: monthly ?? 0, big: monthly ?? 0 } : monthlyRates;
  const bill = isConfirmed && movementDate ? computeRepackPriorStockBill({
    hybridRenewals: source.hybridRenewals,
    seasonalRateDoc: commodity?.rates?.find(r => r.rentType === 'Seasonal' && r.isActive !== false),
    monthlyRateDoc: commodity?.rates?.find(r => r.rentType === 'Monthly' && r.isActive !== false),
    storedRentAmount: source.rentAmount, intakeHamaliRate: source.hamaliRate,
    inwardDate: source.date, movementDate, completedRentThrough: source.completedRentThrough,
    effectiveRentType: effectiveSourceRentType,
    bagType: isHybrid ? 'Hybrid' : 'S/B', isHybrid, oldTotalBags: sourceBags, oldSmallBags: smallBags, oldBigBags: bigBags,
    seasonalRates: effSeasonalRates, monthlyRates: effMonthlyRates,
    smallBagPrice: source.smallBagPrice, bigBagPrice: source.bigBagPrice, bagPrice: source.bagPrice,
    hamaliRate: source.activeHamaliRate ?? effectiveHamaliRate, storageOnly: true, excludePeriodKeys, lockedPeriodKeys,
    yearlyHybridRates: isHybrid ? confirmation?.yearlyHybridRates : undefined,
  }) : null;
  const totalRent = bill?.amount ?? 0;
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
    netStorageRent: totalRent,
    hamaliRate: effectiveHamaliRate,
    hamaliAmount: 0,
    totalAmountToPay: totalRent,
    isConfirmed,
    bagCountLabel,
    excludePeriodKeys,
    seasonalRates: effSeasonalRates,
    monthlyRates: effMonthlyRates,
    ...(isHybrid ? { hybridSeasonalPrice: seasonal ?? 0, hybridMonthlyPrice: monthly ?? 0 } : {}),
    ...(isHybrid && confirmation?.yearlyHybridRates ? { yearlyHybridRates: confirmation.yearlyHybridRates } : {}),
  };
}

