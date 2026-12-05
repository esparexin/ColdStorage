import {
  calculateHamaliAmount,
  deriveHybridRateVisibility,
  deriveNetStorageRate,
  isHybridBagCategory,
  isUnclassifiedCombinedPool,
  resolveEffectiveHamaliRate,
  resolveSeasonalElapsedPeriods,
  shouldEvaluateSeasonalBreakdown,
  type CommodityRate,
  type Grn,
  type GrnInventorySummary,
  type OutwardBagCategory,
  type RentDeliveryBill,
} from '@cold-storage/contracts';
import type { GrnWithdrawal } from '../types';
import { computeOutwardRentCharge, resolveOutwardBillableMonths } from './deliveryRent.helper';
import { validateDeliveryForm } from './deliveryFormValidation.helper';
import { resolveValidationStock } from './eligibleGrn.helper';

export function deriveCreateDeliveryFormState(params: {
  selectedGrn: Grn | null;
  grnSummary: GrnInventorySummary | null;
  createDate: string;
  bagCategory: OutwardBagCategory;
  manualBagPrice: number | '';
  seasonalBagPrice: number | '';
  monthlyBagPrice: number | '';
  withdrawal: GrnWithdrawal;
  createVehicleNumber: string;
  createGpNumber: string;
  createDriverName: string;
  submitting: boolean;
  hamaliRate: number;
  seasonalCommodityRates: { small: number; big: number } | null;
  monthlyCommodityRates: { small: number; big: number } | null;
  commodityRateDocs?: { seasonal: CommodityRate | null; monthly: CommodityRate | null };
  currentCommodityHamaliRate?: number;
  excludePeriodKeys: string[];
  deliveryBills?: RentDeliveryBill[];
}) {
  const {
    selectedGrn, grnSummary, createDate, bagCategory, manualBagPrice, seasonalBagPrice, monthlyBagPrice,
    withdrawal, createVehicleNumber, createGpNumber, createDriverName, submitting, hamaliRate,
    seasonalCommodityRates, monthlyCommodityRates, commodityRateDocs, currentCommodityHamaliRate, excludePeriodKeys, deliveryBills,
  } = params;

  const isLoanHoldActive = Boolean(selectedGrn?.loanStatus === 'TAKEN');
  const deliveryDateVal = createDate || new Date().toISOString().split('T')[0];
  const billableRentMonths = resolveOutwardBillableMonths({
    rentType: selectedGrn?.rentType ?? 'Seasonal',
    inwardDate: selectedGrn?.date,
    deliveryDate: deliveryDateVal,
    rentMonths: selectedGrn?.rentMonths,
  });

  const isHybrid = isHybridBagCategory(bagCategory);
  const smallBags = typeof withdrawal.smallBags === 'number' ? withdrawal.smallBags : 0;
  const bigBags = typeof withdrawal.bigBags === 'number' ? withdrawal.bigBags : 0;
  const hybridQty = typeof withdrawal.quantity === 'number' ? withdrawal.quantity : 0;
  const totalWithdrawingBags = isHybrid ? hybridQty : smallBags + bigBags;

  const hasSeasonalRates = Boolean(seasonalCommodityRates?.small || seasonalCommodityRates?.big);
  const isSeasonalTransitioned = shouldEvaluateSeasonalBreakdown({
    rentType: selectedGrn?.rentType ?? 'Seasonal',
    inwardDate: selectedGrn?.date,
    deliveryDate: deliveryDateVal,
    hasSeasonalRates,
  });
  const rateVisibility = deriveHybridRateVisibility({
    rentType: selectedGrn?.rentType ?? 'Seasonal',
    inwardDate: selectedGrn?.date,
    deliveryDate: deliveryDateVal,
    hasSeasonalRates,
  });

  const isMonthlyTransitioned = selectedGrn?.rentType === 'Monthly' && isSeasonalTransitioned;
  const isSeasonalScope = selectedGrn?.rentType === 'Seasonal' || selectedGrn?.rentType === 'Seasonal_3M' || isSeasonalTransitioned;
  const activeMovId = selectedGrn?.activeMovementId ?? null;
  const activeBills = activeMovId ? (deliveryBills ?? []).filter((b) => b.movementId === activeMovId) : [];
  const hasImmediateRepackHamali = activeBills.some((b) => b.billScope === 'REPACK_NEW_BAGS');
  const activeHamali = activeMovId && (selectedGrn?.activeHamaliRate ?? 0) > 0
    ? Number(selectedGrn!.activeHamaliRate)
    : resolveEffectiveHamaliRate(selectedGrn?.hamaliRate, hamaliRate > 0 ? { isHamaliApplicable: true, hamaliRate } : null);
  const netSeasonal = <T extends number | null | undefined>(r: T): T =>
    (isSeasonalScope && hasImmediateRepackHamali && activeHamali > 0 && typeof r === 'number'
      ? deriveNetStorageRate(r, activeHamali)
      : r) as T;

  const rawOutwardRent = computeOutwardRentCharge({
    rentType: selectedGrn?.rentType ?? 'Seasonal',
    bagCategory,
    smallBags: isHybrid ? 0 : smallBags,
    bigBags: isHybrid ? 0 : bigBags,
    quantity: isHybrid ? hybridQty : undefined,
    manualBagPrice: netSeasonal(isHybrid && typeof manualBagPrice === 'number' ? manualBagPrice : undefined),
    seasonalBagPrice: netSeasonal(isHybrid && typeof seasonalBagPrice === 'number' ? seasonalBagPrice : undefined),
    monthlyBagPrice: isHybrid && typeof monthlyBagPrice === 'number' ? monthlyBagPrice : undefined,
    rentMonths: billableRentMonths,
    inwardDate: selectedGrn?.date,
    deliveryDate: deliveryDateVal,
    smallBagPrice: netSeasonal(isMonthlyTransitioned
      ? (seasonalCommodityRates?.small ?? selectedGrn?.smallBagPrice)
      : (selectedGrn?.smallBagPrice ?? (selectedGrn?.rentType === 'Monthly' ? monthlyCommodityRates?.small : seasonalCommodityRates?.small))),
    bigBagPrice: netSeasonal(isMonthlyTransitioned
      ? (seasonalCommodityRates?.big ?? selectedGrn?.bigBagPrice)
      : (selectedGrn?.bigBagPrice ?? (selectedGrn?.rentType === 'Monthly' ? monthlyCommodityRates?.big : seasonalCommodityRates?.big))),
    bagPrice: netSeasonal(selectedGrn?.bagPrice),
    monthlySmallBagPrice: isMonthlyTransitioned
      ? (selectedGrn?.smallBagPrice ?? selectedGrn?.bagPrice ?? monthlyCommodityRates?.small)
      : (monthlyCommodityRates?.small ?? selectedGrn?.smallBagPrice),
    monthlyBigBagPrice: isMonthlyTransitioned
      ? (selectedGrn?.bigBagPrice ?? selectedGrn?.bagPrice ?? monthlyCommodityRates?.big)
      : (monthlyCommodityRates?.big ?? selectedGrn?.bigBagPrice),
    excludePeriodKeys,
    hamaliRate: hasImmediateRepackHamali ? 0 : activeHamali,
    commodityHamaliRate: currentCommodityHamaliRate ?? activeHamali,
    isHamaliApplicable: (currentCommodityHamaliRate ?? activeHamali) > 0,
    seasonalRateDoc: commodityRateDocs?.seasonal,
    monthlyRateDoc: commodityRateDocs?.monthly,
    hasSeasonalRates,
  });
  const billedRepackBags = activeBills.filter((b) => b.billScope === 'REPACK_NEW_BAGS').reduce((s, b) => s + (b.billedHamaliBags ?? b.totalBags), 0);
  const creditedOutBags = activeBills.filter((b) => b.billScope === 'OUTWARD' && b.hamaliGenerationMode === 'GENERATE' && (b.billedHamaliAmount ?? 0) === 0).reduce((s, b) => s + b.totalBags, 0);
  const monthlyCreditBags = hasImmediateRepackHamali && !isSeasonalScope
    ? Math.min(totalWithdrawingBags, Math.max(0, billedRepackBags - creditedOutBags))
    : 0;
  const outwardRent = monthlyCreditBags > 0 && activeHamali > 0
    ? Math.max(0, rawOutwardRent - calculateHamaliAmount(monthlyCreditBags, activeHamali))
    : rawOutwardRent;

  const availableStock = grnSummary
    ? grnSummary.availableSmallBags + grnSummary.availableBigBags
    : (selectedGrn?.closingBags ?? selectedGrn?.bags ?? 0);
  const isUnsegregatedLot = isUnclassifiedCombinedPool({
    bagType: selectedGrn?.bagType,
    isCompositionVerified: selectedGrn?.isCompositionVerified,
    availableSmallBags: grnSummary?.availableSmallBags,
    availableBigBags: grnSummary?.availableBigBags,
  });
  const perSideValid =
    isHybrid ||
    isUnsegregatedLot ||
    (smallBags <= (grnSummary?.availableSmallBags ?? withdrawal.availableSmall) &&
      bigBags <= (grnSummary?.availableBigBags ?? withdrawal.availableBig));
  const hasValidPrice =
    !isHybrid ||
    ((!rateVisibility.showSeasonalRate || (typeof seasonalBagPrice === 'number' && seasonalBagPrice > 0)) &&
      (!rateVisibility.showMonthlyRate || (typeof monthlyBagPrice === 'number' && monthlyBagPrice > 0)) &&
      (rateVisibility.showSeasonalRate || rateVisibility.showMonthlyRate || (typeof manualBagPrice === 'number' && manualBagPrice > 0)));
  const isFormValid = Boolean(
    selectedGrn && createDate.trim() && createVehicleNumber.trim() && createGpNumber.trim() && createDriverName.trim() &&
      !isLoanHoldActive && !submitting && totalWithdrawingBags > 0 && totalWithdrawingBags <= availableStock &&
      perSideValid && hasValidPrice,
  );

  const elapsedForSettledCheck =
    (selectedGrn?.rentType === 'Seasonal' || isSeasonalTransitioned) && selectedGrn?.date && excludePeriodKeys.length > 0
      ? resolveSeasonalElapsedPeriods(selectedGrn.date, deliveryDateVal)
      : [];
  const firstElapsedSeasonKey = elapsedForSettledCheck.find((p) => p.period === 'SEASON')?.key;
  const hasUnsettledSeason = elapsedForSettledCheck.some(
    (p) => p.period === 'SEASON' && !excludePeriodKeys.includes(p.key),
  );
  const inwardHamaliAlreadySettled = Boolean(
    hasImmediateRepackHamali || (firstElapsedSeasonKey && excludePeriodKeys.includes(firstElapsedSeasonKey) && hasUnsettledSeason),
  );

  return {
    isLoanHoldActive, billableRentMonths, isHybrid, smallBags, bigBags, hybridQty,
    totalWithdrawingBags, rateVisibility, outwardRent, inwardHamaliAlreadySettled, activeHamaliRate: activeHamali, isFormValid,
  };
}

export function runDeliveryFormValidation(params: {
  selectedGrn: Grn | null; grnSummary: GrnInventorySummary | null; withdrawal: GrnWithdrawal;
  createGrnId: string; createDate: string; derived: ReturnType<typeof deriveCreateDeliveryFormState>;
  manualBagPrice: number | ''; seasonalBagPrice: number | ''; monthlyBagPrice: number | '';
  createVehicleNumber: string; createGpNumber: string; createDriverName: string;
}) {
  const { selectedGrn, grnSummary, withdrawal, derived } = params;
  const totalAvail = (grnSummary?.availableSmallBags ?? 0) + (grnSummary?.availableBigBags ?? 0);
  const isCombinedPool = isUnclassifiedCombinedPool({
    bagType: selectedGrn?.bagType, isCompositionVerified: selectedGrn?.isCompositionVerified,
    availableSmallBags: grnSummary?.availableSmallBags, availableBigBags: grnSummary?.availableBigBags,
  });
  const validationStock = resolveValidationStock(grnSummary, withdrawal);

  return validateDeliveryForm({
    createGrnId: params.createGrnId, createDate: params.createDate,
    totalWithdrawingBags: derived.totalWithdrawingBags,
    smallBags: derived.isHybrid ? 0 : derived.smallBags, bigBags: derived.isHybrid ? 0 : derived.bigBags,
    availableSmall: isCombinedPool ? totalAvail : (grnSummary?.availableSmallBags ?? validationStock.availableSmall),
    availableBig: isCombinedPool ? totalAvail : (grnSummary?.availableBigBags ?? validationStock.availableBig),
    availableTotal: totalAvail, isCombinedPool, isHybrid: derived.isHybrid, bagPrice: params.manualBagPrice,
    seasonalBagPrice: typeof params.seasonalBagPrice === 'number' ? params.seasonalBagPrice : undefined,
    monthlyBagPrice: typeof params.monthlyBagPrice === 'number' ? params.monthlyBagPrice : undefined,
    showSeasonalRate: derived.isHybrid && derived.rateVisibility.showSeasonalRate,
    showMonthlyRate: derived.isHybrid && derived.rateVisibility.showMonthlyRate,
    createVehicleNumber: params.createVehicleNumber, createGpNumber: params.createGpNumber, createDriverName: params.createDriverName,
    isLoanHoldActive: derived.isLoanHoldActive, selectedGrnNumber: selectedGrn?.grnNumber, selectedGrnDate: selectedGrn?.date,
  });
}

export function buildDeliverySubmitInputs(params: {
  createGrnId: string; createDate: string; bagCategory: OutwardBagCategory;
  derived: ReturnType<typeof deriveCreateDeliveryFormState>;
  manualBagPrice: number | ''; seasonalBagPrice: number | ''; monthlyBagPrice: number | '';
  createVehicleNumber: string; createDriverName: string; createWeight: number | '';
  createGpNumber: string; createRemarks: string; idempotencyKey: string;
}) {
  const { derived, bagCategory, manualBagPrice, seasonalBagPrice, monthlyBagPrice } = params;
  return {
    grnId: params.createGrnId, createDate: params.createDate,
    smallBags: derived.isHybrid ? 0 : derived.smallBags, bigBags: derived.isHybrid ? 0 : derived.bigBags,
    quantity: derived.isHybrid ? derived.hybridQty : undefined,
    bagCategory, bagType: derived.isHybrid ? ('Hybrid' as const) : ('S/B' as const),
    bagPrice: derived.isHybrid && typeof manualBagPrice === 'number' ? manualBagPrice : undefined,
    seasonalBagPrice: derived.isHybrid && typeof seasonalBagPrice === 'number' ? seasonalBagPrice : undefined,
    monthlyBagPrice: derived.isHybrid && typeof monthlyBagPrice === 'number' ? monthlyBagPrice : undefined,
    rentCharge: derived.outwardRent, createVehicleNumber: params.createVehicleNumber,
    createDriverName: params.createDriverName, createWeight: params.createWeight,
    createGpNumber: params.createGpNumber, createRemarks: params.createRemarks, idempotencyKey: params.idempotencyKey,
  };
}
