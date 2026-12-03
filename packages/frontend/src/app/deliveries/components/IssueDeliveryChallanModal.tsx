'use client';

import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Grn, RentSummaryDto } from '@cold-storage/contracts';
import { Button, Modal } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import type { useCreateDeliveryForm } from '../hooks/useCreateDeliveryForm';
import { IssueDeliveryConfirmDialogs } from './IssueDeliveryConfirmDialogs';
import { IssueDeliveryFormFields } from './IssueDeliveryFormFields';
import styles from './IssueDeliveryChallanModal.module.css';

export interface IssueDeliveryChallanModalProps {
  form: ReturnType<typeof useCreateDeliveryForm>;
  facilityId: string;
  isOpen?: boolean;
  onClose: () => void;
  onPayRent: (account: RentSummaryDto) => void;
  canPayRent: boolean;
  onClearLoan?: (grn: Grn) => void;
  canClearLoan?: boolean;
  onChangeGrn?: () => void;
}

export function IssueDeliveryChallanModal({
  form,
  isOpen = true,
  onClose,
  onPayRent,
  canPayRent,
  onClearLoan,
  canClearLoan = false,
  onChangeGrn,
}: IssueDeliveryChallanModalProps) {
  const [showConfirm, setShowConfirm] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [pendingExitAction, setPendingExitAction] = useState<(() => void) | null>(null);

  const hasUnsavedChanges = Boolean(
    form.totalWithdrawingBags > 0 || form.withdrawal.smallBags !== '' ||
    form.withdrawal.bigBags !== '' || form.withdrawal.quantity !== '' ||
    form.createVehicleNumber.trim() || form.createDriverName.trim() ||
    form.createWeight !== '' || form.createRemarks.trim() ||
    (form.manualBagPrice !== '' && form.manualBagPrice !== form.selectedGrn?.bagPrice),
  );

  const handleGuardedExit = (action?: () => void) => {
    if (!action) return;
    if (hasUnsavedChanges) {
      setPendingExitAction(() => action);
      setShowExitConfirm(true);
    } else {
      action();
    }
  };

  const handleAttemptSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (form.validateForm()) setShowConfirm(true);
  };

  const modalFooter = (
    <div className={styles.footerContainer}>
      <div className={styles.footerLeftActions}>
        <Button id="issue-modal-cancel-btn" variant="outline" onClick={() => handleGuardedExit(onClose)} disabled={form.submitting}>
          Cancel
        </Button>
      </div>
      <div className={styles.footerRightActions}>
        <Button
          id="issue-panel-submit-delivery-btn"
          type="button"
          variant={form.isLoanHoldActive ? 'danger' : 'primary'}
          disabled={!form.isFormValid || form.submitting || form.isLoanHoldActive}
          isLoading={form.submitting}
          leftIcon={!form.submitting ? <Plus size={15} aria-hidden="true" /> : undefined}
          onClick={() => handleAttemptSubmit()}
        >
          {form.isLoanHoldActive ? 'Outward Blocked (Loan Active)' : 'Delivery Challan'}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal isOpen={isOpen} onClose={() => handleGuardedExit(onClose)} title="Issue Outward Delivery Challan" size="xl" footer={modalFooter}>
      <form onSubmit={handleAttemptSubmit} className={styles.modalForm}>
        {form.modalError && (
          <Banner
            message={form.modalError}
            id="delivery-issue-error"
            action={
              canPayRent && form.rentSummary && form.rentSummary.remainingBalance > 0 ? (
                <Button type="button" variant="primary" size="sm" onClick={() => onPayRent(form.rentSummary!)}>
                  Pay Rent Now
                </Button>
              ) : undefined
            }
          />
        )}
        <IssueDeliveryFormFields form={form} onChangeGrn={onChangeGrn} onClearLoan={onClearLoan} canClearLoan={canClearLoan} />
      </form>
      <IssueDeliveryConfirmDialogs
        form={form}
        showConfirm={showConfirm}
        onCloseConfirm={() => setShowConfirm(false)}
        showExitConfirm={showExitConfirm}
        onCancelExit={() => { setShowExitConfirm(false); setPendingExitAction(null); }}
        onConfirmExit={() => {
          setShowExitConfirm(false);
          const act = pendingExitAction;
          setPendingExitAction(null);
          act?.();
        }}
      />
    </Modal>
  );
}
