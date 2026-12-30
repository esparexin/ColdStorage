'use client';

import React, { useState } from 'react';
import type { Commodity, Customer, Grn } from '@cold-storage/contracts';
import { TRANSFER_OWNERSHIP_STEPS } from '@cold-storage/contracts';
import { ConfirmDialog } from '@/components/ui';
import { CustomerFormModal } from '../../customers/components/CustomerFormModal';
import { WizardStepper } from './WizardStepper';
import { TransferStep1Customer } from './TransferStep1Customer';
import { TransferStep2Dues } from './TransferStep2Dues';
import { TransferStep3Dues } from './TransferStep3Dues';
import { TransferStep3Confirm } from './TransferStep3Confirm';
import { useInternalMovementTransferTab } from './useInternalMovementTransferTab';
import type { ExecuteTransferFn } from './transferPayload.helper';
import styles from './InternalMovementModal.module.css';

interface InternalMovementTransferTabProps {
  currentGrn: Grn;
  facilityId: string;
  customers: Customer[];
  commodities?: Commodity[];
  submitting: boolean;
  onExecuteTransfer: ExecuteTransferFn;
  onCustomerAdded?: () => void;
}

export function InternalMovementTransferTab(props: InternalMovementTransferTabProps) {
  const { currentGrn, facilityId, submitting, onCustomerAdded } = props;
  const tab = useInternalMovementTransferTab(props);
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);

  return (
    <>
      <form id="transfer-ownership-form" onSubmit={tab.handleTransferSubmit} className={styles.modalContent}>
        {tab.validationError && (
          <div role="alert" className={styles.noticeBox} style={{ color: 'var(--color-danger-text)', borderColor: 'var(--color-danger)' }}>
            {tab.validationError}
          </div>
        )}
        <WizardStepper
          steps={TRANSFER_OWNERSHIP_STEPS}
          currentStep={tab.step}
          onStepClick={(s) => tab.setStep(s as 1 | 2 | 3 | 4)}
          canNavigateToStep={(s) => s === 1 || (s === 2 ? Boolean(tab.newCustomerId) : Boolean(tab.newCustomerId) && tab.isStep2Valid)}
          disabled={submitting}
        />
        {tab.step === 1 && (
          <TransferStep1Customer
            currentGrn={currentGrn} remainingBags={tab.remainingBags} totalPaid={tab.totalPaid} pendingAmount={tab.pendingAmount}
            isUnbilled={tab.isUnbilled} rentLoading={tab.rentLoading} newCustomerId={tab.newCustomerId} onNewCustomerIdChange={tab.setNewCustomerId}
            candidateCustomers={tab.candidateCustomers} selectedNewCustomer={tab.selectedNewCustomer} submitting={submitting} onNext={tab.handleProceedToStep2}
            onOpenAddCustomer={() => setIsAddingCustomer(true)}
          />
        )}
        {tab.step === 2 && (
          <TransferStep2Dues
            currentGrn={currentGrn} commodity={tab.commodity} remainingBags={tab.remainingBags} isUnverified={tab.isUnverified} confirmedSmallBags={tab.confirmedSmallBags}
            onSmallChange={tab.setConfirmedSmallBags} confirmedBigBags={tab.confirmedBigBags} onBigChange={tab.setConfirmedBigBags}
            sourceBagCategory={tab.sourceBagCategory} onCategoryChange={tab.setSourceBagCategory} sourceBagPrice={tab.sourceBagPrice}
            onPriceChange={tab.setSourceBagPrice} sourceSeasonalBagPrice={tab.sourceSeasonalBagPrice} onSeasonalPriceChange={tab.setSourceSeasonalBagPrice}
            sourceMonthlyBagPrice={tab.sourceMonthlyBagPrice} onMonthlyPriceChange={tab.setSourceMonthlyBagPrice}
            yearlyHybridRates={tab.yearlyHybridRates} onYearlyHybridRatesChange={tab.setYearlyHybridRates} movementDate={tab.movementDate}
            submitting={submitting} onBack={() => tab.setStep(1)} onNext={tab.handleProceedToStep3}
          />
        )}
        {tab.step === 3 && (
          <TransferStep3Dues
            currentGrn={currentGrn} remainingBags={tab.remainingBags} movementDate={tab.movementDate}
            sourceBagCategory={tab.sourceBagCategory} sourceBagPrice={tab.sourceBagPrice}
            sourceSeasonalBagPrice={tab.sourceSeasonalBagPrice} sourceMonthlyBagPrice={tab.sourceMonthlyBagPrice} yearlyHybridRates={tab.yearlyHybridRates}
            confirmedSmallBags={tab.confirmedSmallBags} confirmedBigBags={tab.confirmedBigBags}
            selectedNewCustomer={tab.selectedNewCustomer} totalPaid={tab.totalPaid} outstandingBalance={tab.effectiveDue}
            assessedRent={tab.assessedRent} effectiveDue={tab.effectiveDue} hamaliRate={tab.effectiveHamaliRate} currentCommodityHamaliRate={tab.currentCommodityHamaliRate}
            seasonalRates={tab.seasonalRates} monthlyRates={tab.monthlyRates}
            decision={tab.decision} onDecisionChange={tab.setDecision}
            submitting={submitting} onBack={() => tab.setStep(2)} onNext={tab.handleProceedToStep4}
          />
        )}
        {tab.step === 4 && (
          <TransferStep3Confirm
            currentGrn={currentGrn} selectedNewCustomer={tab.selectedNewCustomer} commodity={tab.commodity} remainingBags={tab.remainingBags}
            confirmedSmallBags={tab.sourceBagCategory === 'Hybrid' ? undefined : tab.confirmedSmallBags}
            confirmedBigBags={tab.sourceBagCategory === 'Hybrid' ? undefined : tab.confirmedBigBags}
            sourceBagCategory={tab.sourceBagCategory}
            destinationChamber={tab.repack.destinationChamber} onDestinationChamberChange={tab.repack.setDestinationChamber}
            partyMark={tab.repack.partyMark} onPartyMarkChange={tab.repack.setPartyMark}
            repackMode={tab.repack.repackMode} onRepackModeChange={tab.repack.setRepackMode}
            repackBagType={tab.repack.repackBagType} onRepackBagTypeChange={tab.repack.setRepackBagType}
            repackSmall={tab.repack.repackSmall} onRepackSmallChange={tab.repack.setRepackSmall}
            repackBig={tab.repack.repackBig} onRepackBigChange={tab.repack.setRepackBig}
            repackQuantity={tab.repack.repackQuantity} onRepackQuantityChange={tab.repack.setRepackQuantity}
            repackSeasonalBagPrice={tab.repack.repackSeasonalBagPrice} onRepackSeasonalBagPriceChange={tab.repack.setRepackSeasonalBagPrice}
            repackMonthlyBagPrice={tab.repack.repackMonthlyBagPrice} onRepackMonthlyBagPriceChange={tab.repack.setRepackMonthlyBagPrice}
            referenceWeight={tab.repack.referenceWeight} onReferenceWeightChange={tab.repack.setReferenceWeight}
            movementDate={tab.movementDate} onMovementDateChange={tab.setMovementDate}
            hamaliRate={tab.effectiveHamaliRate} hamaliAmount={tab.hamaliAmount} commodityHamaliRate={tab.currentCommodityHamaliRate}
            assessedRent={tab.assessedRent} totalPaid={tab.totalPaid} effectiveDue={tab.effectiveDue}
            decision={tab.decision} onDecisionChange={tab.setDecision}
            reason={tab.reason} onReasonChange={tab.setReason}
            remarks={tab.remarks} onRemarksChange={tab.setRemarks}
            submitting={submitting} onBack={() => tab.setStep(3)}
          />
        )}
      </form>

      {tab.showConfirm && (
        <ConfirmDialog
          isOpen={tab.showConfirm}
          title="Confirm Ownership Transfer"
          message={
            <div>
              <p>Are you sure you want to transfer ownership of GRN <strong>{currentGrn.grnNumber}</strong> from <strong>{currentGrn.customerName}</strong> to <strong>{tab.selectedNewCustomer?.name}</strong>?</p>
              <p style={{ marginTop: 'var(--space-2)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)' }}>
                Once confirmed, the transfer will be finalized and this operation cannot be reversed.
              </p>
            </div>
          }
          confirmLabel="Yes, Transfer Ownership"
          confirmVariant="primary"
          isBusy={submitting}
          onCancel={() => tab.setShowConfirm(false)}
          onConfirm={async () => {
            tab.setShowConfirm(false);
            await tab.doExecuteTransfer();
          }}
        />
      )}

      {isAddingCustomer && (
        <CustomerFormModal
          customer={null}
          selectedFacilityId={facilityId ?? null}
          existingCustomers={tab.candidateCustomers}
          onClose={() => setIsAddingCustomer(false)}
          onSuccess={(newCustomer) => {
            setIsAddingCustomer(false);
            if (newCustomer) {
              tab.setNewCustomerId(newCustomer.id);
              tab.setCreatedCustomers((prev) => [...prev, newCustomer]);
            }
            onCustomerAdded?.();
          }}
        />
      )}
    </>
  );
}
