'use client';

import React from 'react';
import type {
  Customer,
  Grn,
  OutwardBagCategory,
  PaymentMode,
  TransferPaymentDecision,
} from '@cold-storage/contracts';
import { TransferRentAssessment } from './TransferRentAssessment';
import { MovementSettlementDecisionSection } from './MovementSettlementDecisionSection';
import { WizardStepActions } from './WizardStepActions';

/**
 * TransferStep3Repack (Step 3: Rent & Dues / Settlement Stage)
 *
 * Authoritative Step 3 of the 4-step Ownership Transfer workflow.
 * Renders Rent Assessment breakdown and Non-Blocking Settlement Decision.
 */
export interface TransferStep3RepackProps {
  currentGrn: Grn;
  remainingBags: number;
  movementDate: string;
  sourceBagCategory: OutwardBagCategory;
  sourceBagPrice: number | '';
  sourceSeasonalBagPrice: number | '';
  sourceMonthlyBagPrice: number | '';
  confirmedSmallBags: number | '';
  confirmedBigBags: number | '';
  selectedNewCustomer?: Customer;
  totalPaid: number;
  outstandingBalance: number;
  assessedRent?: number;
  effectiveDue: number;
  hamaliRate?: number | null;
  seasonalRates?: { small: number; big: number };
  monthlyRates?: { small: number; big: number };
  decision: TransferPaymentDecision;
  onDecisionChange: (d: TransferPaymentDecision) => void;
  settleAmount: number;
  onSettleAmountChange: (a: number) => void;
  paymentMode: PaymentMode;
  onPaymentModeChange: (m: PaymentMode) => void;
  submitting: boolean;
  onBack: () => void;
  onNext: () => void;
}

export function TransferStep3Repack(props: TransferStep3RepackProps) {
  const {
    currentGrn,
    remainingBags,
    movementDate,
    sourceBagCategory,
    sourceBagPrice,
    sourceSeasonalBagPrice,
    sourceMonthlyBagPrice,
    confirmedSmallBags,
    confirmedBigBags,
    selectedNewCustomer,
    totalPaid,
    outstandingBalance,
    assessedRent,
    effectiveDue,
    hamaliRate,
    seasonalRates,
    monthlyRates,
    decision,
    onDecisionChange,
    settleAmount,
    onSettleAmountChange,
    paymentMode,
    onPaymentModeChange,
    submitting,
    onBack,
    onNext,
  } = props;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <TransferRentAssessment
        currentGrn={currentGrn}
        remainingBags={remainingBags}
        movementDate={movementDate}
        sourceBagCategory={sourceBagCategory}
        sourceQuantity={remainingBags}
        sourceBagPrice={sourceBagPrice}
        sourceSeasonalBagPrice={sourceSeasonalBagPrice}
        sourceMonthlyBagPrice={sourceMonthlyBagPrice}
        confirmedSmallBags={confirmedSmallBags}
        confirmedBigBags={confirmedBigBags}
        newCustomerName={selectedNewCustomer?.name}
        totalPaid={totalPaid}
        outstandingBalance={outstandingBalance}
        assessedRent={assessedRent}
        hamaliRate={hamaliRate}
        seasonalRates={seasonalRates}
        monthlyRates={monthlyRates}
      />

      <MovementSettlementDecisionSection
        pendingAmount={effectiveDue}
        decision={decision}
        onDecisionChange={onDecisionChange}
        settleAmount={settleAmount}
        onSettleAmountChange={onSettleAmountChange}
        paymentMode={paymentMode}
        onPaymentModeChange={onPaymentModeChange}
        disabled={submitting}
        transfereeOrTargetName={selectedNewCustomer?.name}
        isTransfer
      />

      <WizardStepActions
        onBack={onBack}
        backLabel="Back to Bag Details"
        onNext={onNext}
        nextLabel="Next: Review & Confirm"
        submitting={submitting}
      />
    </div>
  );
}
