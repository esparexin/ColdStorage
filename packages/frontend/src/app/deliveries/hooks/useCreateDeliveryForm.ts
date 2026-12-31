import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  resolveHybridAgreement, isHybridBagCategory, toExcludedPeriodKeys,
  type CommodityRate, type DeliveryChallan, type DeliverySummary, type Grn, type GrnInventorySummary, type OutwardBagCategory, type YearlyHybridRates,
} from '@cold-storage/contracts';
import { useRentGate } from '@/hooks/useRentGate';
import { clearWithdrawalCounts } from './eligibleGrn.helper';
import { buildDeliveryPayload } from './deliveryPayload.helper';
import { submitDeliveryRequest } from './deliverySubmit.helper';
import {
  EMPTY_WITHDRAWAL, applyLoadedGrnContext, createDeliveryIdempotencyKey,
  fetchAvailableOpenGrns, fetchNextDeliveryGpNumber, findInitialDeliveryGrn, loadGrnDeliveryContext,
} from './deliveryFormLoader.helper';
import { buildDeliverySubmitInputs, deriveCreateDeliveryFormState, runDeliveryFormValidation } from './deliveryFormDerived.helper';
import type { GrnWithdrawal } from '../types';
export function useCreateDeliveryForm(facilityId: string, onSuccess: (newDelivery: DeliveryChallan, summary?: DeliverySummary) => void, initialGrnId?: string) {
  const [availableGrns, setAvailableGrns] = useState<Grn[]>([]); const [loadingGrns, setLoadingGrns] = useState(false); const [grnsError, setGrnsError] = useState<string | null>(null);
  const [createGrnId, setCreateGrnId] = useState(''); const [grnSummary, setGrnSummary] = useState<GrnInventorySummary | null>(null); const [loadingGrnSummary, setLoadingGrnSummary] = useState(false);
  const [createDate, setCreateDate] = useState(() => new Date().toISOString().split('T')[0]); const [bagCategory, setBagCategory] = useState<OutwardBagCategory>('S/B');
  const [manualBagPrice, setManualBagPrice] = useState<number | ''>(''); const [seasonalBagPrice, setSeasonalBagPrice] = useState<number | ''>(''); const [monthlyBagPrice, setMonthlyBagPrice] = useState<number | ''>('');
  const [clearedHybrid, setClearedHybrid] = useState<{ bagPrice?: boolean; seasonalBagPrice?: boolean; monthlyBagPrice?: boolean }>({});
  const [yearlyHybridRates, setYearlyHybridRatesState] = useState<YearlyHybridRates | undefined>(undefined);
  const [withdrawal, setWithdrawal] = useState<GrnWithdrawal>(EMPTY_WITHDRAWAL);
  const [createVehicleNumber, setCreateVehicleNumber] = useState(''); const [createDriverName, setCreateDriverName] = useState('');
  const [createWeight, setCreateWeight] = useState<number | ''>(''); const [createGpNumber, setCreateGpNumber] = useState('');
  const [createRemarks, setCreateRemarks] = useState(''); const [idempotencyKey, setIdempotencyKey] = useState(createDeliveryIdempotencyKey);
  const [modalError, setModalError] = useState<string | null>(null); const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false); const [hamaliRate, setHamaliRate] = useState<number>(0); const [currentCommodityHamaliRate, setCurrentCommodityHamaliRate] = useState<number | undefined>(undefined);
  const [seasonalCommodityRates, setSeasonalCommodityRates] = useState<{ small: number; big: number } | null>(null); const [monthlyCommodityRates, setMonthlyCommodityRates] = useState<{ small: number; big: number } | null>(null);
  const [commodityRateDocs, setCommodityRateDocs] = useState<{ seasonal: CommodityRate | null; monthly: CommodityRate | null }>({ seasonal: null, monthly: null });
  const rentGate = useRentGate();
  const grnRequestSeqRef = useRef(0); const activeFacilityRef = useRef(facilityId);
  useEffect(() => {
    activeFacilityRef.current = facilityId; grnRequestSeqRef.current += 1;
    setAvailableGrns([]); setGrnsError(null); setCreateGrnId(''); setGrnSummary(null); setLoadingGrns(Boolean(facilityId));
  }, [facilityId]);
  const clearFieldError = (key: string) => setFieldErrors((prev) => (!prev[key] ? prev : Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key))));
  const fetchAvailableGrns = useCallback(async () => {
    if (!facilityId) { setAvailableGrns([]); setGrnsError(null); setLoadingGrns(false); return; }
    const reqId = ++grnRequestSeqRef.current;
    setLoadingGrns(true); setGrnsError(null);
    const result = await fetchAvailableOpenGrns(facilityId);
    if (reqId !== grnRequestSeqRef.current || activeFacilityRef.current !== facilityId) return;
    if (result.ok) { setAvailableGrns(result.items); setGrnsError(null); }
    else { setAvailableGrns([]); setGrnsError(result.error); }
    setLoadingGrns(false);
  }, [facilityId]);
  const fetchNextGpNumber = useCallback(async () => {
    if (!facilityId) return;
    const gp = await fetchNextDeliveryGpNumber(facilityId);
    if (gp) setCreateGpNumber((prev) => (prev ? prev : gp));
  }, [facilityId]);
  useEffect(() => { void fetchNextGpNumber(); }, [fetchNextGpNumber]);
  const handleSelectGrn = useCallback(async (grnId: string) => {
    setCreateGrnId(grnId); setGrnSummary(null); setWithdrawal(EMPTY_WITHDRAWAL); setBagCategory('S/B');
    setManualBagPrice(''); setSeasonalBagPrice(''); setMonthlyBagPrice(''); setClearedHybrid({}); setYearlyHybridRatesState(undefined); setModalError(null); setFieldErrors({});
    setSeasonalCommodityRates(null); setMonthlyCommodityRates(null); setCommodityRateDocs({ seasonal: null, monthly: null }); setHamaliRate(0); setCurrentCommodityHamaliRate(undefined); rentGate.resetRentGate();
    if (!facilityId || !grnId) return;
    const matched = availableGrns.find((g) => g.id === grnId || g.grnNumber === grnId);
    const targetId = matched ? matched.id : grnId;
    if (matched && (matched.closingBags ?? matched.bags) <= 0) { setModalError('Consignment has no available stock remaining for outward delivery'); return; }
    if (matched && matched.status === 'CLOSED') { setModalError(`Consignment '${matched.grnNumber}' is CLOSED. Select an open surviving consignment.`); return; }
    setLoadingGrnSummary(true);
    const isHybridGrn = matched?.bagType === 'Hybrid' || isHybridBagCategory(matched?.bagType);
    const grnPrice = matched?.bagPrice ?? '';
    setBagCategory(isHybridGrn ? 'Hybrid' : 'S/B');
    setManualBagPrice(isHybridGrn ? grnPrice : '');
    const agreement = matched && isHybridGrn ? resolveHybridAgreement(matched) : null;
    setSeasonalBagPrice(agreement?.seasonalRate ?? ''); setMonthlyBagPrice(agreement?.monthlyRate ?? '');
    if (typeof matched?.hamaliRate === 'number') setHamaliRate(matched.hamaliRate);

    try {
      const ctx = await loadGrnDeliveryContext({ facilityId, targetId, matched, isHybridGrn, grnPrice, refreshRentGate: rentGate.refreshRentGate });
      applyLoadedGrnContext(ctx, { setGrnSummary, setWithdrawal, setHamaliRate, setCurrentCommodityHamaliRate, setSeasonalCommodityRates, setMonthlyCommodityRates, setCommodityRateDocs, setSeasonalBagPrice, setMonthlyBagPrice });
    } catch { setModalError('Failed to load GRN stock summary'); }
    finally { setLoadingGrnSummary(false); }
  }, [facilityId, rentGate, availableGrns]);

  const autoSelectedGrnRef = useRef<string | null>(null);
  useEffect(() => {
    if (initialGrnId && availableGrns.length > 0 && !createGrnId && autoSelectedGrnRef.current !== initialGrnId) {
      const match = findInitialDeliveryGrn(availableGrns, initialGrnId);
      if (match) { autoSelectedGrnRef.current = initialGrnId; void handleSelectGrn(match.id); }
    }
  }, [initialGrnId, availableGrns, createGrnId, handleSelectGrn]);

  const selectedGrn = availableGrns.find((g) => g.id === createGrnId) || null;
  const excludePeriodKeys = useMemo(() => toExcludedPeriodKeys(rentGate.rentSummary?.extensions ?? []), [rentGate.rentSummary?.extensions]);
  const derived = deriveCreateDeliveryFormState({
    selectedGrn, grnSummary, createDate, bagCategory,
    manualBagPrice: clearedHybrid.bagPrice ? null : manualBagPrice, seasonalBagPrice: clearedHybrid.seasonalBagPrice ? null : seasonalBagPrice,
    monthlyBagPrice: clearedHybrid.monthlyBagPrice ? null : monthlyBagPrice, yearlyHybridRates, withdrawal, createVehicleNumber, createGpNumber, createDriverName,
    submitting, hamaliRate, seasonalCommodityRates, monthlyCommodityRates, commodityRateDocs, currentCommodityHamaliRate, excludePeriodKeys, deliveryBills: rentGate.rentSummary?.deliveryBills,
  });
  const prices = { manualBagPrice, monthlyBagPrice, seasonalBagPrice, yearlyHybridRates };
  const handleBagCategoryChange = (cat: OutwardBagCategory) => {
    setBagCategory(cat); setWithdrawal((prev) => clearWithdrawalCounts(prev)); setClearedHybrid({}); setYearlyHybridRatesState(undefined);
    clearFieldError('bags'); clearFieldError('smallBags'); clearFieldError('bigBags'); clearFieldError('bagPrice'); clearFieldError('seasonalBagPrice'); clearFieldError('monthlyBagPrice'); clearFieldError('yearlyHybridRates');
    if (!isHybridBagCategory(cat)) { setManualBagPrice(''); setSeasonalBagPrice(''); setMonthlyBagPrice(''); }
    else if (selectedGrn && (selectedGrn.bagType === 'Hybrid' || isHybridBagCategory(selectedGrn.bagType))) {
      const a = resolveHybridAgreement(selectedGrn); setManualBagPrice(selectedGrn.bagPrice ?? ''); setSeasonalBagPrice(a.seasonalRate ?? ''); setMonthlyBagPrice(a.monthlyRate ?? '');
    }
  };
  const setHybridRate = (field: 'bagPrice' | 'seasonalBagPrice' | 'monthlyBagPrice', setter: (v: number | '') => void) => (v: number | '') => { setter(v); setClearedHybrid((p) => ({ ...p, [field]: v === '' })); clearFieldError(field); };
  const setYearlyHybridRates = (v: YearlyHybridRates | undefined) => { setYearlyHybridRatesState(v); clearFieldError('yearlyHybridRates'); };

  const validateForm = (): boolean => {
    if (derived.rateGap) return false;
    const validation = runDeliveryFormValidation({
      selectedGrn, grnSummary, withdrawal, createGrnId, createDate, derived,
      ...prices, createVehicleNumber, createGpNumber, createDriverName,
    });
    if (!validation.isValid) { setFieldErrors(validation.errors); setModalError(validation.modalError); return false; }
    setFieldErrors({}); setModalError(null);
    return true;
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!facilityId || !validateForm()) return;
    setSubmitting(true); setModalError(null); setFieldErrors({});
    try {
      const responseData = await submitDeliveryRequest(facilityId, buildDeliveryPayload(buildDeliverySubmitInputs({
        createGrnId, createDate, bagCategory, derived, ...prices,
        createVehicleNumber, createDriverName, createWeight, createGpNumber, createRemarks, idempotencyKey,
      })));
      setIdempotencyKey(createDeliveryIdempotencyKey());
      onSuccess(responseData.delivery, responseData.summary);
    } catch (err: unknown) { setModalError(err instanceof Error ? err.message : 'Failed to issue delivery challan'); }
    finally { setSubmitting(false); }
  };

  return {
    availableGrns, loadingGrns, grnsError, createGrnId, grnSummary, loadingGrnSummary, createDate, bagCategory, outwardRent: derived.outwardRent, periodRatesByKey: derived.periodRatesByKey, isRatesInclusiveOfHamali: derived.isRatesInclusiveOfHamali, inwardHamaliAlreadySettled: derived.inwardHamaliAlreadySettled, withdrawal,
    setCreateDate: (v: string) => { setCreateDate(v); clearFieldError('date'); }, setBagCategory: handleBagCategoryChange,
    ...prices, rateVisibility: derived.rateVisibility, lockedPeriodKeys: derived.lockedPeriodKeys, inwardDate: derived.inwardDate, completedRentThrough: derived.completedRentThrough,
    setManualBagPrice: setHybridRate('bagPrice', setManualBagPrice), setSeasonalBagPrice: setHybridRate('seasonalBagPrice', setSeasonalBagPrice), setMonthlyBagPrice: setHybridRate('monthlyBagPrice', setMonthlyBagPrice), setYearlyHybridRates,
    setWithdrawalSmallBags: (val: number | '') => { setWithdrawal((prev) => ({ ...prev, smallBags: val })); clearFieldError('bags'); clearFieldError('smallBags'); },
    setWithdrawalBigBags: (val: number | '') => { setWithdrawal((prev) => ({ ...prev, bigBags: val })); clearFieldError('bags'); clearFieldError('bigBags'); },
    setWithdrawalQuantity: (val: number | '') => { setWithdrawal((prev) => ({ ...prev, quantity: val })); clearFieldError('bags'); },
    createVehicleNumber, setCreateVehicleNumber: (v: string) => { setCreateVehicleNumber(v); clearFieldError('vehicleNumber'); },
    createDriverName, setCreateDriverName: (v: string) => { setCreateDriverName(v); clearFieldError('driverName'); },
    createWeight, setCreateWeight, createGpNumber, setCreateGpNumber: (v: string) => { setCreateGpNumber(v); clearFieldError('gpNumber'); },
    createRemarks, setCreateRemarks, rateGap: derived.rateGap, modalError: derived.rateGap ?? modalError, fieldErrors, clearFieldError, submitting, hamaliRate: derived.activeHamaliRate, currentCommodityHamaliRate, totalWithdrawingBags: derived.totalWithdrawingBags,
    fetchAvailableGrns, handleSelectGrn, handleSubmit, validateForm, selectedGrn, isLoanHoldActive: derived.isLoanHoldActive, billableRentMonths: derived.billableRentMonths,
    seasonalCommodityRates: selectedGrn?.rentType === 'Seasonal_3M' ? derived.initial ?? seasonalCommodityRates : seasonalCommodityRates,
    monthlyCommodityRates: selectedGrn?.rentType === 'Monthly' ? derived.initial ?? monthlyCommodityRates : monthlyCommodityRates, monthlyPricing: derived.monthlyPricing, isFormValid: derived.isFormValid, rentSummary: rentGate.rentSummary, rentLoading: rentGate.rentLoading,
    refreshRentGate: rentGate.refreshRentGate,
  };
}
