import {
  subscriptionHamaliBasis, resolveOutwardHybridAgreement, validateOutwardHybridRates, physicalHamaliRate, resolvePhysicalOutward, subscriptionRateGap, resolveOutwardStorageContext, calculateHamaliAmount, resolveCalendarPeriodRates, resolveInitialSubscriptionRates,
  deriveHybridRateVisibility,
  isHybridBagCategory,
  isUnclassifiedCombinedPool,
  resolveCompletedMonthlyPreRepackCycles,
  resolveEffectiveHamaliRate, resolveRepackedLockedPeriodKeys, resolveSeasonalElapsedPeriods,
  shouldEvaluateSeasonalBreakdown, validateYearlyHybridRates,
  type CommodityRate, type Grn, type GrnInventorySummary, type OutwardBagCategory, type RentDeliveryBill, type YearlyHybridRates,
} from '@cold-storage/contracts';
import type { GrnWithdrawal } from '../types';
import { computeOutwardRentCharge, resolveOutwardBillableMonths } from './deliveryRent.helper';
import { validateDeliveryForm } from './deliveryFormValidation.helper';
import { resolveValidationStock, sumGrnAvailableBags } from './eligibleGrn.helper';

export function deriveCreateDeliveryFormState(params: {
  selectedGrn: Grn | null;
  grnSummary: GrnInventorySummary | null;
  createDate: string;
  bagCategory: OutwardBagCategory;
  manualBagPrice: number | '' | null;
  seasonalBagPrice: number | '' | null;
  monthlyBagPrice: number | '' | null;
  yearlyHybridRates?: YearlyHybridRates;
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
    selectedGrn, grnSummary, createDate, bagCategory, manualBagPrice, seasonalBagPrice, monthlyBagPrice, yearlyHybridRates,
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
    rentType: selectedGrn?.rentType ?? 'Seasonal', inwardDate: selectedGrn?.date, deliveryDate: deliveryDateVal, hasSeasonalRates,
  });
  const rateVisibility = deriveHybridRateVisibility({
    rentType: selectedGrn?.rentType ?? 'Seasonal', inwardDate: selectedGrn?.date, deliveryDate: deliveryDateVal, hasSeasonalRates,
  });
  const isMonthlyTransitioned = selectedGrn?.rentType === 'Monthly' && isSeasonalTransitioned;
  const isSeasonalScope = selectedGrn?.rentType === 'Seasonal' || selectedGrn?.rentType === 'Seasonal_3M' || isSeasonalTransitioned;
  const activeMovId = selectedGrn?.activeMovementId ?? null;
  const activeBills = activeMovId ? (deliveryBills ?? []).filter((b) => b.movementId === activeMovId) : [];
  const hasImmediateRepackHamali = activeBills.some((b) => b.billScope === 'REPACK_NEW_BAGS');
  const repackDate = selectedGrn?.completedRentThrough ?? (activeMovId ? activeBills[0]?.date ?? selectedGrn?.mergedAt : null);
  const monthlyStartCycleIndex = selectedGrn?.rentType === 'Seasonal_3M' && selectedGrn.completedRentThrough
    ? resolveCompletedMonthlyPreRepackCycles(selectedGrn.date, selectedGrn.completedRentThrough, deliveryDateVal)
    : selectedGrn?.rentType === 'Monthly' && !isMonthlyTransitioned && repackDate
    ? resolveCompletedMonthlyPreRepackCycles(selectedGrn.date, repackDate, deliveryDateVal)
    : 0;
  const activeHamali = selectedGrn?.activeHamaliRate != null
    ? Number(subscriptionHamaliBasis(selectedGrn, hasImmediateRepackHamali))
    : !activeMovId && selectedGrn?.hamaliAmount === 0
      ? 0
      : resolveEffectiveHamaliRate(selectedGrn?.hamaliRate, hamaliRate > 0 ? { isHamaliApplicable: true, hamaliRate } : null);
  const useSingleHybridInput = isHybrid && !rateVisibility.showSeasonalRate && !rateVisibility.showMonthlyRate;
  const storageCtx = selectedGrn ? resolveOutwardStorageContext(selectedGrn, isSeasonalTransitioned, repackDate) : null;
  const inwardDate = storageCtx?.inwardDate;
  const hybridAgreement = selectedGrn && isHybrid ? resolveOutwardHybridAgreement(selectedGrn, {
    bagPrice: useSingleHybridInput ? (manualBagPrice === '' ? undefined : manualBagPrice) : (manualBagPrice === null ? null : undefined),
    seasonalBagPrice: seasonalBagPrice === '' ? undefined : seasonalBagPrice,
    monthlyBagPrice: monthlyBagPrice === '' ? undefined : monthlyBagPrice,
  }, { respectExplicitClear: true }) : null;
  const lockedPeriodKeys = selectedGrn && isHybrid ? resolveRepackedLockedPeriodKeys(selectedGrn) : [];
  const completedThroughForYr = storageCtx?.completedRentThrough;
  const yrErr = selectedGrn && isHybrid && yearlyHybridRates && Object.keys(yearlyHybridRates).length > 0
    ? validateYearlyHybridRates({
        rentType: selectedGrn.rentType, inwardDate: inwardDate!, operationalDate: deliveryDateVal,
        completedRentThrough: completedThroughForYr, excludePeriodKeys, yearlyHybridRates, lockedPeriodKeys, hamaliRate: activeHamali,
      }) : null;
  const hybridRateError = (selectedGrn && isHybrid && hybridAgreement
    ? Object.values(validateOutwardHybridRates({ ...rateVisibility,
        seasonalBagPrice: hybridAgreement.seasonalRate ?? hybridAgreement.flatRate,
        monthlyBagPrice: hybridAgreement.monthlyRate ?? hybridAgreement.flatRate,
        bagPrice: hybridAgreement.flatRate ?? hybridAgreement.seasonalRate ?? hybridAgreement.monthlyRate,
        hamaliRate: activeHamali, backendLabels: true }))[0] : undefined) ?? (yrErr || undefined);
  const periodRatesByKey = selectedGrn && !isHybrid && inwardDate && isSeasonalTransitioned && selectedGrn.rentType !== 'Seasonal_3M' && commodityRateDocs
    ? resolveCalendarPeriodRates({
        grn: selectedGrn, inwardDate, deliveryDate: deliveryDateVal,
        seasonalRateDoc: commodityRateDocs.seasonal, monthlyRateDoc: commodityRateDocs.monthly,
        fallbackMonthlyRates: monthlyCommodityRates ?? seasonalCommodityRates ?? { small: 0, big: 0 },
        dispatchHamali: activeHamali, isHamaliApplicable: activeHamali > 0, hamaliAlreadySettled: hasImmediateRepackHamali,
      }) : undefined;
  const initial = selectedGrn && !isHybrid && !isMonthlyTransitioned && selectedGrn.rentType !== 'Seasonal'
    ? resolveInitialSubscriptionRates(selectedGrn, selectedGrn.rentType === 'Monthly' ? commodityRateDocs?.monthly : commodityRateDocs?.seasonal, activeHamali)
    : undefined;
  const monthlyPricing = { startCycleIndex: monthlyStartCycleIndex, monthlyRateDoc: commodityRateDocs?.monthly, hamaliAlreadySettled: hasImmediateRepackHamali };
  const rateGap = selectedGrn && !isHybrid && commodityRateDocs ? subscriptionRateGap(selectedGrn, deliveryDateVal, commodityRateDocs, excludePeriodKeys) : undefined;
  const rawOutwardRent = rateGap || hybridRateError ? 0 : computeOutwardRentCharge({
    rentType: selectedGrn?.rentType ?? 'Seasonal',
    bagCategory,
    smallBags: isHybrid ? 0 : smallBags,
    bigBags: isHybrid ? 0 : bigBags,
    quantity: isHybrid ? hybridQty : undefined,
    manualBagPrice: isHybrid ? (hybridAgreement?.flatRate ?? undefined) : undefined,
    seasonalBagPrice: isHybrid ? (hybridAgreement?.seasonalRate ?? hybridAgreement?.flatRate ?? undefined) : undefined,
    monthlyBagPrice: isHybrid ? (hybridAgreement?.monthlyRate ?? hybridAgreement?.flatRate ?? undefined) : undefined,
    rentMonths: billableRentMonths,
    inwardDate, periodRatesByKey,
    deliveryDate: deliveryDateVal,
    smallBagPrice: isHybrid ? undefined : initial?.small ?? (isMonthlyTransitioned
      ? (seasonalCommodityRates?.small ?? selectedGrn?.smallBagPrice)
      : (selectedGrn?.smallBagPrice ?? (selectedGrn?.rentType === 'Monthly' ? monthlyCommodityRates?.small : seasonalCommodityRates?.small))),
    bigBagPrice: isHybrid ? undefined : initial?.big ?? (isMonthlyTransitioned
      ? (seasonalCommodityRates?.big ?? selectedGrn?.bigBagPrice)
      : (selectedGrn?.bigBagPrice ?? (selectedGrn?.rentType === 'Monthly' ? monthlyCommodityRates?.big : seasonalCommodityRates?.big))),
    bagPrice: isHybrid ? (hybridAgreement?.flatRate ?? selectedGrn?.bagPrice) : selectedGrn?.bagPrice,
    yearlyHybridRates: isHybrid ? yearlyHybridRates : undefined, completedRentThrough: completedThroughForYr, lockedPeriodKeys,
    monthlySmallBagPrice: isHybrid ? undefined : (isMonthlyTransitioned
      ? (selectedGrn?.smallBagPrice ?? selectedGrn?.bagPrice ?? monthlyCommodityRates?.small)
      : (monthlyCommodityRates?.small ?? selectedGrn?.smallBagPrice)),
    monthlyBigBagPrice: isHybrid ? undefined : (isMonthlyTransitioned
      ? (selectedGrn?.bigBagPrice ?? selectedGrn?.bagPrice ?? monthlyCommodityRates?.big)
      : (monthlyCommodityRates?.big ?? selectedGrn?.bigBagPrice)),
    excludePeriodKeys,
    hamaliRate: activeHamali,
    commodityHamaliRate: activeHamali, isHamaliApplicable: activeHamali > 0,
    seasonalRateDoc: isHybrid ? undefined : commodityRateDocs?.seasonal,
    monthlyRateDoc: isHybrid ? undefined : commodityRateDocs?.monthly,
    hasSeasonalRates,
    hamaliAlreadySettled: hasImmediateRepackHamali && (isSeasonalScope || monthlyStartCycleIndex > 0),
    monthlyStartCycleIndex,
  });
  const billedRepackBags = activeBills.filter((b) => b.billScope === 'REPACK_NEW_BAGS').reduce((s, b) => s + (b.billedHamaliBags ?? b.totalBags), 0);
  const creditedOutBags = activeBills.filter((b) => b.billScope === 'OUTWARD' && b.hamaliGenerationMode === 'GENERATE' && (b.billedHamaliAmount ?? 0) === 0).reduce((s, b) => s + b.totalBags, 0);
  const monthlyCreditBags = hasImmediateRepackHamali && !isSeasonalScope && monthlyStartCycleIndex === 0
    ? Math.min(totalWithdrawingBags, Math.max(0, billedRepackBags - creditedOutBags))
    : 0;
  const gross = monthlyCreditBags > 0 && activeHamali > 0
    ? Math.max(0, rawOutwardRent - calculateHamaliAmount(monthlyCreditBags, activeHamali))
    : rawOutwardRent;

  const availableStock = grnSummary
    ? sumGrnAvailableBags(grnSummary)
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
  const hasValidPrice = !isHybrid || !hybridRateError;
  const isFormValid = Boolean(
    !rateGap && !hybridRateError && selectedGrn && createDate.trim() && createVehicleNumber.trim() && createGpNumber.trim() && createDriverName.trim() &&
      !isLoanHoldActive && !submitting && totalWithdrawingBags > 0 && totalWithdrawingBags <= availableStock && perSideValid && hasValidPrice,
  );

  const elapsedForSettledCheck =
    (selectedGrn?.rentType === 'Seasonal' || isSeasonalTransitioned) && selectedGrn?.date && excludePeriodKeys.length > 0
      ? resolveSeasonalElapsedPeriods(selectedGrn.date, deliveryDateVal)
      : [];
  const firstEligibleKey = elapsedForSettledCheck[0]?.key;
  const hasUnsettledPeriod = elapsedForSettledCheck.some((p) => !excludePeriodKeys.includes(p.key));
  const inwardHamaliAlreadySettled = hasImmediateRepackHamali || Boolean(firstEligibleKey && excludePeriodKeys.includes(firstEligibleKey) && hasUnsettledPeriod);
  const isRatesInclusiveOfHamali = isHybrid || !firstEligibleKey || !excludePeriodKeys.includes(firstEligibleKey);
  const configuredHamali = physicalHamaliRate(deliveryDateVal, currentCommodityHamaliRate, [commodityRateDocs?.seasonal, commodityRateDocs?.monthly]);
  const outwardRent = gross > 0 ? resolvePhysicalOutward({ gross, bags: totalWithdrawingBags, subscriptionHamali: activeHamali, configuredHamali, settled: inwardHamaliAlreadySettled }).totalAmount : 0;
  return {
    isLoanHoldActive, billableRentMonths, isHybrid, smallBags, bigBags, hybridQty, lockedPeriodKeys, inwardDate, completedRentThrough: completedThroughForYr, excludePeriodKeys,
    hybridRateError, totalWithdrawingBags, rateVisibility, rateGap, initial, monthlyPricing: { ...monthlyPricing, configuredHamali, gross, settled: inwardHamaliAlreadySettled }, periodRatesByKey, outwardRent, isRatesInclusiveOfHamali, inwardHamaliAlreadySettled, activeHamaliRate: activeHamali, isFormValid,
  };
}

export function runDeliveryFormValidation(params: {
  selectedGrn: Grn | null; grnSummary: GrnInventorySummary | null; withdrawal: GrnWithdrawal;
  createGrnId: string; createDate: string; derived: ReturnType<typeof deriveCreateDeliveryFormState>;
  manualBagPrice: number | ''; seasonalBagPrice: number | ''; monthlyBagPrice: number | ''; yearlyHybridRates?: YearlyHybridRates;
  createVehicleNumber: string; createGpNumber: string; createDriverName: string;
}) {
  const { selectedGrn, grnSummary, withdrawal, derived } = params;
  const totalAvail = grnSummary ? sumGrnAvailableBags(grnSummary) : 0;
  const isCombinedPool = isUnclassifiedCombinedPool({
    bagType: selectedGrn?.bagType, isCompositionVerified: selectedGrn?.isCompositionVerified,
    availableSmallBags: grnSummary?.availableSmallBags, availableBigBags: grnSummary?.availableBigBags,
  });
  const validationStock = resolveValidationStock(grnSummary, withdrawal);

  return validateDeliveryForm({
    createGrnId: params.createGrnId, createDate: params.createDate, totalWithdrawingBags: derived.totalWithdrawingBags,
    smallBags: derived.isHybrid ? 0 : derived.smallBags, bigBags: derived.isHybrid ? 0 : derived.bigBags,
    availableSmall: grnSummary?.availableSmallBags ?? validationStock.availableSmall,
    availableBig: grnSummary?.availableBigBags ?? validationStock.availableBig,
    availableTotal: totalAvail, isCombinedPool, isHybrid: derived.isHybrid, bagPrice: params.manualBagPrice,
    seasonalBagPrice: typeof params.seasonalBagPrice === 'number' ? params.seasonalBagPrice : undefined,
    monthlyBagPrice: typeof params.monthlyBagPrice === 'number' ? params.monthlyBagPrice : undefined,
    yearlyHybridRates: derived.isHybrid ? params.yearlyHybridRates : undefined,
    rentType: selectedGrn?.rentType, inwardDate: derived.inwardDate,
    completedRentThrough: derived.completedRentThrough, excludePeriodKeys: derived.excludePeriodKeys, lockedPeriodKeys: derived.lockedPeriodKeys,
    showSeasonalRate: derived.isHybrid && derived.rateVisibility.showSeasonalRate,
    showMonthlyRate: derived.isHybrid && derived.rateVisibility.showMonthlyRate,
    hamaliRate: derived.activeHamaliRate, createVehicleNumber: params.createVehicleNumber,
    createGpNumber: params.createGpNumber, createDriverName: params.createDriverName,
    isLoanHoldActive: derived.isLoanHoldActive, selectedGrnNumber: selectedGrn?.grnNumber, selectedGrnDate: selectedGrn?.date,
  });
}

export function buildDeliverySubmitInputs(params: {
  createGrnId: string; createDate: string; bagCategory: OutwardBagCategory;
  derived: ReturnType<typeof deriveCreateDeliveryFormState>;
  manualBagPrice: number | ''; seasonalBagPrice: number | ''; monthlyBagPrice: number | ''; yearlyHybridRates?: YearlyHybridRates;
  createVehicleNumber: string; createDriverName: string; createWeight: number | '';
  createGpNumber: string; createRemarks: string; idempotencyKey: string;
}) {
  const { derived, bagCategory, manualBagPrice, seasonalBagPrice, monthlyBagPrice, yearlyHybridRates } = params;
  const useManual = derived.isHybrid && !derived.rateVisibility.showSeasonalRate && !derived.rateVisibility.showMonthlyRate;
  return {
    grnId: params.createGrnId, createDate: params.createDate,
    smallBags: derived.isHybrid ? 0 : derived.smallBags, bigBags: derived.isHybrid ? 0 : derived.bigBags,
    quantity: derived.isHybrid ? derived.hybridQty : undefined,
    bagCategory, bagType: derived.isHybrid ? ('Hybrid' as const) : ('S/B' as const),
    bagPrice: useManual && typeof manualBagPrice === 'number' ? manualBagPrice : undefined,
    seasonalBagPrice: derived.isHybrid && derived.rateVisibility.showSeasonalRate && typeof seasonalBagPrice === 'number' ? seasonalBagPrice : undefined,
    monthlyBagPrice: derived.isHybrid && derived.rateVisibility.showMonthlyRate && typeof monthlyBagPrice === 'number' ? monthlyBagPrice : undefined,
    yearlyHybridRates: derived.isHybrid ? yearlyHybridRates : undefined,
    rentCharge: derived.outwardRent, createVehicleNumber: params.createVehicleNumber,
    createDriverName: params.createDriverName, createWeight: params.createWeight,
    createGpNumber: params.createGpNumber, createRemarks: params.createRemarks, idempotencyKey: params.idempotencyKey,
  };
}
