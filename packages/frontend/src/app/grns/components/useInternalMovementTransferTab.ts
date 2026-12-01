'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  clampBagAllocation, isHybridBagCategory, resolveStoredCompositionVerified, resolveTotalRentObligation, toOperationalBagType,
  type Commodity, type Customer, type Grn, type OutwardBagCategory,
  type TransferPaymentDecision, type TransferSettlementDetails,
} from '@cold-storage/contracts';
import { useRentGate } from '@/hooks/useRentGate';
import { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { deriveAutoInheritedBagComposition, type BagConfirmationValue } from './bagConfirmation.helper';
import { validateTransferPayment } from './internalMovementPayload.helper';
import { buildTransferExecutionArgs } from './transferPayload.helper';
import { validateTransferConfirmation } from './transferTabValidation.helper';
import { resolveCandidateTransferees } from './transferCandidateCustomer.helper';
import { resolveInitialHybridTransferRates, resolveTransferRates } from './transferRentRates.helper';

export interface UseInternalMovementTransferTabProps {
  currentGrn: Grn;
  facilityId: string;
  customers: Customer[];
  commodities?: Commodity[];
  onExecuteTransfer: (
    newCustomerId: string, movementDate: string, reason: string, remarks?: string,
    paymentDecision?: TransferPaymentDecision, settlementDetails?: TransferSettlementDetails,
    confirmation?: {
      confirmedSmallBags?: number; confirmedBigBags?: number;
      sourceBagCategory?: OutwardBagCategory; sourceQuantity?: number;
      sourceBagPrice?: number; sourceSeasonalBagPrice?: number; sourceMonthlyBagPrice?: number;
    },
    repack?: {
      destinationChamber?: string; resultingBagType?: import('@cold-storage/contracts').BagType;
      repackedSmallBags?: number; repackedBigBags?: number;
      repackedQuantity?: number; referenceWeight?: number;
      partyMark?: string;
    },
  ) => Promise<void>;
}

export function useInternalMovementTransferTab({
  currentGrn, facilityId, customers, commodities, onExecuteTransfer,
}: UseInternalMovementTransferTabProps) {
  const [showConfirm, setShowConfirm] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [newCustomerId, setNewCustomerId] = useState('');
  const [createdCustomers, setCreatedCustomers] = useState<Customer[]>([]);
  const [movementDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState(''); const [remarks, setRemarks] = useState('');
  const [decision, setDecision] = useState<TransferPaymentDecision>('AGREED_PENDING');
  const [validationError, setValidationError] = useState<string | null>(null);

  const remainingBags = currentGrn.closingBags ?? currentGrn.bags;
  const isVerified = resolveStoredCompositionVerified(currentGrn);
  const autoComp = useMemo(
    () => deriveAutoInheritedBagComposition([currentGrn], remainingBags),
    [currentGrn, remainingBags],
  );
  const [confirmedSmallBags, setConfirmedSmallBags] = useState<number | ''>(
    isVerified && typeof autoComp.smallBags === 'number' ? autoComp.smallBags : '',
  );
  const [confirmedBigBags, setConfirmedBigBags] = useState<number | ''>(
    isVerified && typeof autoComp.bigBags === 'number' ? autoComp.bigBags : '',
  );

  const handleConfirmedSmallChange = (val: number | '') => {
    if (val === '') { setConfirmedSmallBags(''); return; }
    const other = typeof confirmedBigBags === 'number' ? confirmedBigBags : 0;
    const clamped = clampBagAllocation(val, other, remainingBags);
    setConfirmedSmallBags(clamped);
    if (clamped === remainingBags) setConfirmedBigBags(0);
  };

  const handleConfirmedBigChange = (val: number | '') => {
    if (val === '') { setConfirmedBigBags(''); return; }
    const other = typeof confirmedSmallBags === 'number' ? confirmedSmallBags : 0;
    const clamped = clampBagAllocation(val, other, remainingBags);
    setConfirmedBigBags(clamped);
    if (clamped === remainingBags) setConfirmedSmallBags(0);
  };
  const commodity = useMemo(() => commodities?.find((c) => c.id === currentGrn.commodityId), [commodities, currentGrn.commodityId]);
  const initialHybridRates = resolveInitialHybridTransferRates(currentGrn, commodity);
  const [sourceBagCategory, setSourceBagCategory] = useState<OutwardBagCategory>(
    toOperationalBagType(currentGrn.bagType),
  );
  const [sourceBagPrice, setSourceBagPrice] = useState<number | ''>(initialHybridRates.bagPrice);
  const [sourceSeasonalBagPrice, setSourceSeasonalBagPrice] = useState<number | ''>(initialHybridRates.seasonalBagPrice);
  const [sourceMonthlyBagPrice, setSourceMonthlyBagPrice] = useState<number | ''>(initialHybridRates.monthlyBagPrice);

  const handleSourceBagCategoryChange = (nextCategory: OutwardBagCategory) => {
    setSourceBagCategory(nextCategory);
    if (!isHybridBagCategory(nextCategory)) {
      setSourceBagPrice('');
      setSourceSeasonalBagPrice('');
      setSourceMonthlyBagPrice('');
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

  const effectiveHamaliRate = useMemo(() => {
    if (typeof currentGrn.hamaliRate === 'number') return currentGrn.hamaliRate;
    const isApp = commodity?.isHamaliApplicable ?? ((commodity?.hamaliRate ?? 0) > 0);
    return isApp ? (commodity?.hamaliRate ?? 0) : 0;
  }, [currentGrn.hamaliRate, commodity]);

  const bagConfirmation = useMemo<BagConfirmationValue>(() => ({
    category: (sourceBagCategory || 'S/B') as OutwardBagCategory,
    quantity: isHybrid ? remainingBags : '',
    bagPrice: typeof sourceBagPrice === 'number' ? sourceBagPrice : '',
    seasonalBagPrice: typeof sourceSeasonalBagPrice === 'number' ? sourceSeasonalBagPrice : '',
    monthlyBagPrice: typeof sourceMonthlyBagPrice === 'number' ? sourceMonthlyBagPrice : '',
    smallBags: typeof confirmedSmallBags === 'number' ? confirmedSmallBags : '',
    bigBags: typeof confirmedBigBags === 'number' ? confirmedBigBags : '',
  }), [sourceBagCategory, isHybrid, remainingBags, sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice, confirmedSmallBags, confirmedBigBags]);

  const rentCalc = useMemo(() => calculateMergeSourceRentSummary({
    source: currentGrn,
    confirmation: bagConfirmation,
    movementDate,
    commodityHamaliRate: effectiveHamaliRate,
    summary: rentSummary,
    commodity,
    isTransfer: true,
  }), [currentGrn, bagConfirmation, movementDate, effectiveHamaliRate, rentSummary, commodity]);

  const assessedRent = rentCalc.totalRent;
  const hamaliAmount = rentCalc.hamaliAmount;
  const totalPaid = rentSummary?.totalPaid ?? 0;
  const pendingAmount = rentSummary?.remainingBalance ?? 0;
  const effectiveObligation = resolveTotalRentObligation({
    rentType: currentGrn.rentType,
    rentAmount: rentCalc.totalRent,
    outwardRentCharges: 0,
    extensionAmounts: rentSummary?.extensions?.map((e) => e.finalAmount),
    hamaliShare: rentCalc.hamaliAmount,
    remainingBags: currentGrn.closingBags ?? currentGrn.bags,
    totalBags: currentGrn.bags,
  });
  const effectiveDue = Math.max(0, effectiveObligation - totalPaid);
  const isUnbilled = totalPaid === 0 && effectiveDue === 0 && (rentSummary?.rentAmount ?? 0) === 0;

  const handleProceedToStep2 = () => {
    setValidationError(null);
    if (!newCustomerId) return setValidationError('Please select the new customer to transfer ownership to.');
    if (remainingBags <= 0) return setValidationError('Cannot transfer ownership: No stock remaining in this GRN.');
    setStep(2);
  };

  const handleProceedToStep3 = () => {
    setValidationError(null);
    const confirmErr = validateTransferConfirmation({
      remainingBags, confirmedSmallBags, confirmedBigBags,
      sourceBagCategory, sourceQuantity: isHybrid ? remainingBags : undefined,
      sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice,
    });
    if (confirmErr) return setValidationError(confirmErr);
    setStep(3);
  };

  const handleProceedToStep4 = () => {
    setValidationError(null);
    const payErr = validateTransferPayment(decision);
    if (payErr) return setValidationError(payErr);
    setStep(4);
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    if (!newCustomerId) return setValidationError('Select the new customer to transfer ownership to.');
    if (remainingBags <= 0) return setValidationError('Cannot transfer ownership: No stock remaining in this GRN.');
    if (reason.trim().length < 5) return setValidationError('Audit reason must be at least 5 characters.');
    setShowConfirm(true);
  };

  const doExecuteTransfer = async () => {
    const { conf, repack } = buildTransferExecutionArgs({
      isHybrid, sourceBagCategory, remainingBags,
      sourceBagPrice, sourceSeasonalBagPrice, sourceMonthlyBagPrice,
      confirmedSmallBags, confirmedBigBags,
      destinationChamber: currentGrn.chamber || '',
      resultingBagType: isHybrid ? 'Hybrid' : 'S/B',
      referenceWeight: currentGrn.totalBagsWeight ?? undefined,
      partyMark: currentGrn.partyMark || '',
    });

    await onExecuteTransfer(
      newCustomerId, movementDate, reason.trim(), remarks.trim() || undefined,
      effectiveDue > 0 ? decision : undefined,
      undefined,
      conf, repack,
    );
  };

  return {
    step, setStep, showConfirm, setShowConfirm, newCustomerId, setNewCustomerId,
    setCreatedCustomers, movementDate, reason, setReason, remarks, setRemarks,
    decision, setDecision,
    validationError, remainingBags,
    confirmedSmallBags, setConfirmedSmallBags: handleConfirmedSmallChange,
    confirmedBigBags, setConfirmedBigBags: handleConfirmedBigChange,
    sourceBagCategory, setSourceBagCategory: handleSourceBagCategoryChange, sourceBagPrice, setSourceBagPrice,
    sourceSeasonalBagPrice, setSourceSeasonalBagPrice: handleSourceSeasonalPriceChange, sourceMonthlyBagPrice, setSourceMonthlyBagPrice,
    rentLoading, candidateCustomers, selectedNewCustomer,
    isUnverified, seasonalRates, monthlyRates, assessedRent, effectiveHamaliRate, hamaliAmount,
    totalPaid, pendingAmount, isUnbilled, effectiveDue,
    handleProceedToStep2, handleProceedToStep3, handleProceedToStep4, handleTransferSubmit, doExecuteTransfer,
  };
}
