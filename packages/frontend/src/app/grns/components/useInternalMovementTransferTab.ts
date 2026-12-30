'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  clampBagAllocation, isHybridBagCategory, resolveEffectiveGrnRentType, resolveRepackedLockedPeriodKeys,
  resolveStoredCompositionVerified, toOperationalBagType, validateYearlyHybridRates,
  type Commodity, type Customer, type Grn, type OutwardBagCategory, type TransferPaymentDecision, type YearlyHybridRates,
} from '@cold-storage/contracts';
import { useRentGate } from '@/hooks/useRentGate';
import { deriveAutoInheritedBagComposition } from './bagConfirmation.helper';
import { validateTransferPayment } from './internalMovementPayload.helper';
import { buildTransferExecutionArgs, type ExecuteTransferFn } from './transferPayload.helper';
import { validateTransferConfirmation, validateTransferStep1, validateTransferSubmit } from './transferTabValidation.helper';
import { resolveCandidateTransferees } from './transferCandidateCustomer.helper';
import { resolveInitialHybridTransferRates, resolveTransferRates } from './transferRentRates.helper';
import { computeTransferTabRentState } from './transferRentAssessment.helper';
import { useMergeRepackForm } from './useMergeRepackForm';

export interface UseInternalMovementTransferTabProps {
  currentGrn: Grn; facilityId: string; customers: Customer[]; commodities?: Commodity[]; onExecuteTransfer: ExecuteTransferFn;
}

export function useInternalMovementTransferTab({
  currentGrn, facilityId, customers, commodities, onExecuteTransfer,
}: UseInternalMovementTransferTabProps) {
  const [showConfirm, setShowConfirm] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [newCustomerId, setNewCustomerId] = useState('');
  const [createdCustomers, setCreatedCustomers] = useState<Customer[]>([]);
  const [movementDate, setMovementDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [decision, setDecision] = useState<TransferPaymentDecision>('AGREED_PENDING');
  const [validationError, setValidationError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(globalThis.crypto?.randomUUID?.() ?? `trf-${Date.now()}`);

  const remainingBags = currentGrn.closingBags ?? currentGrn.bags;
  const isVerified = resolveStoredCompositionVerified(currentGrn);
  const autoComp = useMemo(() => deriveAutoInheritedBagComposition([currentGrn], remainingBags), [currentGrn, remainingBags]);
  const [confirmedSmallBags, setConfirmedSmallBags] = useState<number | ''>(isVerified && typeof autoComp.smallBags === 'number' ? autoComp.smallBags : '');
  const [confirmedBigBags, setConfirmedBigBags] = useState<number | ''>(isVerified && typeof autoComp.bigBags === 'number' ? autoComp.bigBags : '');
  const clampConfirmedBag = (val: number | '', other: number | '', setSelf: (v: number | '') => void, setOther: (v: number | '') => void) => {
    if (val === '') { setSelf(''); return; }
    const clamped = clampBagAllocation(val, typeof other === 'number' ? other : 0, remainingBags);
    setSelf(clamped);
    if (clamped === remainingBags) setOther(0);
  };

  const commodity = useMemo(() => commodities?.find((c) => c.id === currentGrn.commodityId), [commodities, currentGrn.commodityId]);
  const initialHybridRates = resolveInitialHybridTransferRates(currentGrn);
  const [sourceBagCategory, setSourceBagCategory] = useState<OutwardBagCategory>(toOperationalBagType(currentGrn.bagType));
  const [sourceBagPrice, setSourceBagPrice] = useState<number | ''>(initialHybridRates.bagPrice);
  const [sourceSeasonalBagPrice, setSourceSeasonalBagPrice] = useState<number | ''>(initialHybridRates.seasonalBagPrice);
  const [sourceMonthlyBagPrice, setSourceMonthlyBagPrice] = useState<number | ''>(initialHybridRates.monthlyBagPrice);
  const [yearlyHybridRates, setYearlyHybridRates] = useState<YearlyHybridRates | undefined>(undefined);
  const repack = useMergeRepackForm(false, currentGrn.chamber || '', currentGrn.partyMark || '');

  const handleSourceBagCategoryChange = (nextCategory: OutwardBagCategory) => {
    setSourceBagCategory(nextCategory);
    if (!isHybridBagCategory(nextCategory)) {
      setSourceBagPrice(''); setSourceSeasonalBagPrice(''); setSourceMonthlyBagPrice(''); setYearlyHybridRates(undefined);
    } else if (!sourceSeasonalBagPrice && !sourceMonthlyBagPrice && !sourceBagPrice) {
      const defaults = resolveInitialHybridTransferRates(currentGrn, commodity);
      setSourceBagPrice(defaults.bagPrice); setSourceSeasonalBagPrice(defaults.seasonalBagPrice); setSourceMonthlyBagPrice(defaults.monthlyBagPrice);
    }
  };
  const { rentSummary, rentLoading, refreshRentGate } = useRentGate();
  useEffect(() => { void refreshRentGate(facilityId, currentGrn.id); }, [facilityId, currentGrn.id, refreshRentGate]);

  const candidateCustomers = useMemo(() => resolveCandidateTransferees(customers, currentGrn.customerId, createdCustomers), [customers, currentGrn.customerId, createdCustomers]);
  const selectedNewCustomer = useMemo(() => candidateCustomers.find((c) => c.id === newCustomerId), [candidateCustomers, newCustomerId]);
  const isUnverified = !isVerified;
  const isHybrid = isHybridBagCategory(sourceBagCategory);
  const { seasonalRates, monthlyRates } = useMemo(() => resolveTransferRates(currentGrn, commodity), [currentGrn, commodity]);
  const rentState = useMemo(() => computeTransferTabRentState({
    currentGrn, commodity, sourceBagCategory, remainingBags, sourceBagPrice,
    sourceSeasonalBagPrice, sourceMonthlyBagPrice, yearlyHybridRates, confirmedSmallBags, confirmedBigBags, movementDate, rentSummary,
  }), [currentGrn, commodity, sourceBagCategory, remainingBags, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice, yearlyHybridRates, confirmedSmallBags, confirmedBigBags, movementDate, rentSummary]);

  const yrErr = isHybrid && yearlyHybridRates ? validateYearlyHybridRates({
    rentType: resolveEffectiveGrnRentType({ rentType: currentGrn.rentType, inwardDate: currentGrn.date, asOfDate: movementDate }),
    inwardDate: currentGrn.date, operationalDate: movementDate, completedRentThrough: currentGrn.completedRentThrough,
    completedOnly: true, lockedPeriodKeys: resolveRepackedLockedPeriodKeys(currentGrn),
    hamaliRate: currentGrn.activeHamaliRate ?? currentGrn.hamaliRate ?? 0, yearlyHybridRates,
  }) : null;
  const step2ValidationError = useMemo(() => validateTransferConfirmation({
    remainingBags, confirmedSmallBags, confirmedBigBags, sourceBagCategory,
    sourceQuantity: isHybrid ? remainingBags : undefined, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice,
  }) ?? yrErr, [remainingBags, confirmedSmallBags, confirmedBigBags, sourceBagCategory, isHybrid, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice, yrErr]);

  const runWithValidation = (err: string | null, onValid: () => void) => { setValidationError(err); if (!err) onValid(); };
  const handleProceedToStep2 = () => runWithValidation(validateTransferStep1(newCustomerId, remainingBags), () => setStep(2));
  const handleProceedToStep3 = () => runWithValidation(step2ValidationError, () => setStep(3));
  const handleProceedToStep4 = () => runWithValidation(validateTransferPayment(decision), () => {
    repack.setRepackBagType(toOperationalBagType(sourceBagCategory));
    if (isHybrid && !repack.repackSeasonalBagPrice && !repack.repackMonthlyBagPrice) {
      repack.setRepackSeasonalBagPrice(sourceSeasonalBagPrice); repack.setRepackMonthlyBagPrice(sourceMonthlyBagPrice);
    }
    setStep(4);
  });
  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runWithValidation(validateTransferSubmit(newCustomerId, remainingBags, reason, {
      repackMode: repack.repackMode, repackBagType: repack.repackBagType, repackSmall: repack.repackSmall,
      repackBig: repack.repackBig, repackQuantity: repack.repackQuantity, repackBagPrice: repack.repackBagPrice,
      repackSeasonalBagPrice: repack.repackSeasonalBagPrice, repackMonthlyBagPrice: repack.repackMonthlyBagPrice,
      destinationChamber: repack.destinationChamber,
    }), () => setShowConfirm(true));
  };
  const doExecuteTransfer = async () => {
    const { conf, repack: repackArgs } = buildTransferExecutionArgs({
      isHybrid, sourceBagCategory, remainingBags, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice, yearlyHybridRates,
      confirmedSmallBags, confirmedBigBags, destinationChamber: repack.destinationChamber || currentGrn.chamber || '',
      resultingBagType: repack.repackMode ? repack.repackBagType : (isHybrid ? 'Hybrid' : 'S/B'),
      isRepackSelected: repack.repackMode, repackedSmallBags: repack.repackSmall, repackedBigBags: repack.repackBig,
      repackedQuantity: repack.repackQuantity, repackBagPrice: repack.repackBagPrice,
      repackSeasonalBagPrice: repack.repackSeasonalBagPrice, repackMonthlyBagPrice: repack.repackMonthlyBagPrice,
      referenceWeight: typeof repack.referenceWeight === 'number' ? repack.referenceWeight : (currentGrn.totalBagsWeight ?? undefined),
      partyMark: repack.partyMark, idempotencyKey: idempotencyKeyRef.current,
    });
    await onExecuteTransfer(newCustomerId, movementDate, reason.trim(), remarks.trim() || undefined,
      (rentState.effectiveDue > 0 || repack.repackMode) ? decision : undefined, undefined, conf, repackArgs);
  };

  return {
    step, setStep, showConfirm, setShowConfirm, newCustomerId, setNewCustomerId, setCreatedCustomers,
    movementDate, setMovementDate, reason, setReason, remarks, setRemarks, decision, setDecision,
    validationError, remainingBags, commodity, isStep2Valid: step2ValidationError === null,
    confirmedSmallBags, setConfirmedSmallBags: (v: number | '') => clampConfirmedBag(v, confirmedBigBags, setConfirmedSmallBags, setConfirmedBigBags),
    confirmedBigBags, setConfirmedBigBags: (v: number | '') => clampConfirmedBag(v, confirmedSmallBags, setConfirmedBigBags, setConfirmedSmallBags),
    sourceBagCategory, setSourceBagCategory: handleSourceBagCategoryChange, sourceBagPrice, setSourceBagPrice,
    sourceSeasonalBagPrice, setSourceSeasonalBagPrice: (v: number | '') => { setSourceSeasonalBagPrice(v); setSourceBagPrice(v); },
    sourceMonthlyBagPrice, setSourceMonthlyBagPrice, yearlyHybridRates, setYearlyHybridRates, rentLoading, candidateCustomers, selectedNewCustomer,
    isUnverified, seasonalRates, monthlyRates, repack, ...rentState,
    handleProceedToStep2, handleProceedToStep3, handleProceedToStep4, handleTransferSubmit, doExecuteTransfer,
  };
}
