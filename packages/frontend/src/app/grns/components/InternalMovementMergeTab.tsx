'use client';

import React, { useState } from 'react';
import { MERGE_GRN_STEPS } from '@cold-storage/contracts';
import { ConfirmDialog } from '@/components/ui';
import { WizardStepper } from './WizardStepper';
import { MergeConfirmSummary } from './MergeConfirmSummary';
import { MergeWizardStepBody } from './MergeWizardStepBody';
import { canNavigateMergeStep } from './mergeStepValidation.helper';
import {
  useInternalMovementMergeTab,
  type UseInternalMovementMergeTabProps,
} from './useInternalMovementMergeTab';
import styles from './InternalMovementModal.module.css';

type InternalMovementMergeTabProps = UseInternalMovementMergeTabProps;

export function InternalMovementMergeTab(props: InternalMovementMergeTabProps) {
  const [showConfirm, setShowConfirm] = useState(false);
  const { submitting, initiatingGrnId, commodities } = props;
  const merge = useInternalMovementMergeTab(props);

  const onFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (merge.step === 4) {
      if (merge.reason.trim().length < 5 || (!merge.repackMode && merge.hasMixedBagFamilies)) {
        void merge.handleMergeSubmit(e);
        return;
      }
      setShowConfirm(true);
    }
  };

  return (
    <>
      <form id="merge-grn-form" onSubmit={onFormSubmit} className={styles.modalContent}>
        {merge.validationError && (
          <div role="alert" className={styles.noticeBox} style={{ color: 'var(--color-danger-text)', borderColor: 'var(--color-danger)' }}>
            {merge.validationError}
          </div>
        )}
        <WizardStepper
          steps={MERGE_GRN_STEPS}
          currentStep={merge.step}
          onStepClick={(s) => {
            if (s === 2 && merge.step === 1) {
              merge.handleProceedToStep2();
              return;
            }
            merge.setValidationError(null);
            merge.setStep(s as 1 | 2 | 3 | 4);
          }}
          canNavigateToStep={(s) => canNavigateMergeStep({ targetStep: s, targetGrnId: merge.targetGrnId, isTargetLoanHold: merge.isTargetLoanHold, targetGrn: merge.targetGrn, targetCurrentRemaining: merge.targetCurrentRemaining, selectedSourceIds: merge.selectedSourceIds, selectedSources: merge.selectedSources, sourceConfirmations: merge.sourceConfirmations, targetConfirmation: merge.targetConfirmation, movementDate: merge.movementDate })}
          disabled={submitting}
        />
        <MergeWizardStepBody
          merge={merge}
          commodities={commodities}
          submitting={submitting}
          initiatingGrnId={initiatingGrnId}
        />
      </form>
      {showConfirm && (
        <ConfirmDialog
          isOpen={showConfirm}
          title="Confirm GRN Merge & Repacking"
          size="md"
          message={
            <MergeConfirmSummary
              targetGrnNumber={merge.targetGrn.grnNumber}
              targetCustomerName={merge.targetGrn.customerName}
              sourceGrnNumbers={merge.selectedSources.map((s) => s.grnNumber)}
              totalSourceBags={merge.totalSourceBags}
              resultingBagType={merge.resultingBagType}
              repackMode={merge.repackMode}
              actualRepackedBags={merge.actualRepackedBags}
              repackSmall={merge.repackSmall}
              repackBig={merge.repackBig}
              repackBagType={merge.repackBagType}
              commodityHamaliRate={merge.commodityHamaliRate}
              repackHamaliCharge={merge.repackHamaliCharge}
              totalConsolidatedBags={merge.targetCurrentRemaining + merge.totalSourceBags}
            />
          }
          confirmLabel="Yes, Execute Merge"
          confirmVariant="primary"
          isBusy={submitting}
          onCancel={() => setShowConfirm(false)}
          onConfirm={async () => {
            setShowConfirm(false);
            await merge.handleMergeSubmit({ preventDefault: () => {} } as React.FormEvent);
          }}
        />
      )}
    </>
  );
}
