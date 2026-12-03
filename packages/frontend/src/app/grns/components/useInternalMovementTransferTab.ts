'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  clampBagAllocation, isHybridBagCategory, resolveStoredCompositionVerified, toOperationalBagType,
  type Commodity, type Customer, type Grn, type OutwardBagCategory, type TransferPaymentDecision,
} from '@cold-storage/contracts';
import { useRentGate } from '@/hooks/useRentGate';
import { deriveAutoInheritedBagComposition } from './bagConfirmation.helper';
import { validateTransferPayment } from './internalMovementPayload.helper';
import { buildTransferExecutionArgs, type ExecuteTransferFn } from './transferPayload.helper';
import { validateTransferConfirmation, validateTransferStep1, validateTransferSubmit } from './transferTabValidation.helper';
import { resolveCandidateTransferees } from './transferCandidateCustomer.helper';
import { resolveInitialHybridTransferRates, resolveTransferRates } from './transferRentRates.helper';
import { computeTransferTabRentState } from './transferRentAssessment.helper';

export interface UseInternalMovementTransferTabProps {
  currentGrn: Grn;
  facilityId: string;
  customers: Customer[];
  commodities?: Commodity[];
  onExecuteTransfer: ExecuteTransferFn;
}

export function useInternalMovementTransferTab({
  currentGrn, facilityId, customers, commodities, onExecuteTransfer,
}: UseInternalMovementTransferTabProps) {
  const [showConfirm, setShowConfirm] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [newCustomerId, setNewCustomerId] = useState('');
  const [createdCustomers, setCreatedCustomers] = useState<Customer[]>([]);
  const [movementDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [decision, setDecision] = useState<TransferPaymentDecision>('AGREED_PENDING');
  const [validationError, setValidationError] = useState<string | null>(null);

  const remainingBags = currentGrn.closingBags ?? currentGrn.bags;
  const isVerified = resolveStoredCompositionVerified(currentGrn);
  const autoComp = useMemo(() => deriveAutoInheritedBagComposition([currentGrn], remainingBags), [currentGrn, remainingBags]);
  const [confirmedSmallBags, setConfirmedSmallBags] = useState<number | ''>(
    isVerified && typeof autoComp.smallBags === 'number' ? autoComp.smallBags : '',
  );
  const [confirmedBigBags, setConfirmedBigBags] = useState<number | ''>(
    isVerified && typeof autoComp.bigBags === 'number' ? autoComp.bigBags : '',
  );

  const clampConfirmedBag = (
    val: number | '', other: number | '', setSelf: (v: number | '') => void, setOther: (v: number | '') => void,
  ) => {
    if (val === '') { setSelf(''); return; }
    const clamped = clampBagAllocation(val, typeof other === 'number' ? other : 0, remainingBags);
    setSelf(clamped);
    if (clamped === remainingBags) setOther(0);
  };

  const commodity = useMemo(() => commodities?.find((c) => c.id === currentGrn.commodityId), [commodities, currentGrn.commodityId]);
  const initialHybridRates = resolveInitialHybridTransferRates(currentGrn, commodity);
  const [sourceBagCategory, setSourceBagCategory] = useState<OutwardBagCategory>(toOperationalBagType(currentGrn.bagType));
  const [sourceBagPrice, setSourceBagPrice] = useState<number | ''>(initialHybridRates.bagPrice);
  const [sourceSeasonalBagPrice, setSourceSeasonalBagPrice] = useState<number | ''>(initialHybridRates.seasonalBagPrice);
  const [sourceMonthlyBagPrice, setSourceMonthlyBagPrice] = useState<number | ''>(initialHybridRates.monthlyBagPrice);

  const handleSourceBagCategoryChange = (nextCategory: OutwardBagCategory) => {
    setSourceBagCategory(nextCategory);
    if (!isHybridBagCategory(nextCategory)) {
      setSourceBagPrice(''); setSourceSeasonalBagPrice(''); setSourceMonthlyBagPrice('');
    }
  };

  const handleSourceSeasonalPriceChange = (val: number | '') => {
    setSourceSeasonalBagPrice(val);
    setSourceBagPrice(val);
  };

  const { rentSummary, rentLoading, refreshRentGate } = useRentGate();
  useEffect(() => { void refreshRentGate(facilityId, currentGrn.id); }, [facilityId, currentGrn.id, refreshRentGate]);

  const candidateCustomers = useMemo(
    () => resolveCandidateTransferees(customers, currentGrn.customerId, createdCustomers),
    [customers, currentGrn.customerId, createdCustomers],
  );
  const selectedNewCustomer = useMemo(() => candidateCustomers.find((c) => c.id === newCustomerId), [candidateCustomers, newCustomerId]);
  const isUnverified = !isVerified;
  const isHybrid = isHybridBagCategory(sourceBagCategory);
  const { seasonalRates, monthlyRates } = useMemo(() => resolveTransferRates(currentGrn, commodity), [currentGrn, commodity]);

  const rentState = useMemo(
    () => computeTransferTabRentState({
      currentGrn, commodity, sourceBagCategory, remainingBags, sourceBagPrice,
      sourceSeasonalBagPrice, sourceMonthlyBagPrice, confirmedSmallBags, confirmedBigBags, movementDate, rentSummary,
    }),
    [currentGrn, commodity, sourceBagCategory, remainingBags, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice, confirmedSmallBags, confirmedBigBags, movementDate, rentSummary],
  );

  const runWithValidation = (err: string | null, onValid: () => void) => {
    setValidationError(err);
    if (!err) onValid();
  };

  const handleProceedToStep2 = () => runWithValidation(validateTransferStep1(newCustomerId, remainingBags), () => setStep(2));
  const handleProceedToStep3 = () => runWithValidation(validateTransferConfirmation({
    remainingBags, confirmedSmallBags, confirmedBigBags, sourceBagCategory,
    sourceQuantity: isHybrid ? remainingBags : undefined,
    sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice,
  }), () => setStep(3));
  const handleProceedToStep4 = () => runWithValidation(validateTransferPayment(decision), () => setStep(4));
  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runWithValidation(validateTransferSubmit(newCustomerId, remainingBags, reason), () => setShowConfirm(true));
  };

  const doExecuteTransfer = async () => {
    const { conf, repack } = buildTransferExecutionArgs({
      isHybrid, sourceBagCategory, remainingBags, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice,
      confirmedSmallBags, confirmedBigBags, destinationChamber: currentGrn.chamber || '',
      resultingBagType: isHybrid ? 'Hybrid' : 'S/B', referenceWeight: currentGrn.totalBagsWeight ?? undefined,
      partyMark: currentGrn.partyMark || '',
    });
    await onExecuteTransfer(
      newCustomerId, movementDate, reason.trim(), remarks.trim() || undefined,
      rentState.effectiveDue > 0 ? decision : undefined, undefined, conf, repack,
    );
  };

  return {
    step, setStep, showConfirm, setShowConfirm, newCustomerId, setNewCustomerId,
    setCreatedCustomers, movementDate, reason, setReason, remarks, setRemarks,
    decision, setDecision, validationError, remainingBags,
    confirmedSmallBags, setConfirmedSmallBags: (v: number | '') => clampConfirmedBag(v, confirmedBigBags, setConfirmedSmallBags, setConfirmedBigBags),
    confirmedBigBags, setConfirmedBigBags: (v: number | '') => clampConfirmedBag(v, confirmedSmallBags, setConfirmedBigBags, setConfirmedSmallBags),
    sourceBagCategory, setSourceBagCategory: handleSourceBagCategoryChange, sourceBagPrice, setSourceBagPrice,
    sourceSeasonalBagPrice, setSourceSeasonalBagPrice: handleSourceSeasonalPriceChange, sourceMonthlyBagPrice, setSourceMonthlyBagPrice,
    rentLoading, candidateCustomers, selectedNewCustomer, isUnverified, seasonalRates, monthlyRates,
    ...rentState,
    handleProceedToStep2, handleProceedToStep3, handleProceedToStep4, handleTransferSubmit, doExecuteTransfer,
  };
}
