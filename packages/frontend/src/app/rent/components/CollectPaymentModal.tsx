'use client';

import React from 'react';
import type { DeliveryChallan, RentSummaryDto } from '@cold-storage/contracts';
import { Button, ConfirmDialog, Modal } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { useCollectPaymentForm } from '../hooks/useCollectPaymentForm';
import { useCollectPaymentScope } from '../hooks/useCollectPaymentScope';
import { CollectPaymentModeInputs } from './CollectPaymentModeInputs';
import { CollectPaymentScopeFields } from './CollectPaymentScopeFields';
import { ConsolidatedBillsTable } from './ConsolidatedBillsTable';
import { RentSummaryOverview } from './RentSummaryOverview';
import styles from '../page.module.css';

interface CollectPaymentModalProps {
  account: RentSummaryDto;
  delivery?: DeliveryChallan | null;
  selectedFacilityId: string;
  onClose: () => void;
  onPaymentSuccess: (summary?: RentSummaryDto) => void;
}

export function CollectPaymentModal({
  account,
  delivery: initialDelivery,
  selectedFacilityId,
  onClose,
  onPaymentSuccess,
}: CollectPaymentModalProps) {
  const scope = useCollectPaymentScope(selectedFacilityId, account, initialDelivery);

  const form = useCollectPaymentForm({
    account,
    delivery: scope.activeDelivery,
    selectedFacilityId,
    consolidatedTotal: scope.isConsolidated ? scope.consolidatedGrandTotal : undefined,
    onPaymentSuccess,
  });

  const { attemptExit, isConfirmOpen, confirmExit, cancelExit } = useUnsavedChanges(
    form.isDirty && !form.collectSubmitting,
  );
  const handleRequestClose = () => attemptExit(onClose);
  const collectError = form.collectError ?? scope.error;
  const scopeUnavailable = scope.loading || Boolean(scope.error) ||
    (!scope.activeDelivery && Boolean(scope.selectedDeliveryId));

  return (
    <>
      <Modal
        isOpen
        onClose={handleRequestClose}
        title={scope.modalTitle}
        subtitle={scope.modalSubtitle}
        size="md"
      >
        <form onSubmit={scopeUnavailable ? (e) => e.preventDefault() : form.handleSubmit}>
          <div className={styles.modalBody}>
            {collectError && <Banner message={collectError} id="collect-error" />}
            <RentSummaryOverview account={account} delivery={scope.activeDelivery} />

            {scope.isConsolidated && (
              <ConsolidatedBillsTable
                deliveries={scope.consolidatedDeliveries}
                grandTotal={scope.consolidatedGrandTotal}
              />
            )}

            <CollectPaymentScopeFields
              unsettledDeliveries={scope.unsettledDeliveries}
              consolidatedCount={scope.consolidatedDeliveries.length}
              canConsolidate={scope.canConsolidate}
              consolidatedGrandTotal={scope.consolidatedGrandTotal}
              selectedDeliveryId={scope.selectedDeliveryId}
              onSelectDelivery={scope.selectDelivery}
              notice={scope.notice}
              targetRemainingBalance={form.targetRemainingBalance}
              pendingAfterPayment={form.pendingAfterPayment}
              collectAmount={form.collectAmount}
              readOnly={Boolean(scope.activeDelivery) || scope.isConsolidated}
              setCollectAmount={form.setCollectAmount}
              collectError={form.collectError}
            />

            <CollectPaymentModeInputs
              collectMode={form.collectMode}
              setCollectMode={form.setCollectMode}
              collectDate={form.collectDate}
              setCollectDate={form.setCollectDate}
              upiReference={form.upiReference}
              setUpiReference={form.setUpiReference}
              collectNotes={form.collectNotes}
              setCollectNotes={form.setCollectNotes}
            />
          </div>

          <div className={styles.modalFooter}>
            <Button variant="outline" onClick={handleRequestClose} disabled={form.collectSubmitting}>
              Cancel
            </Button>
            <Button
              id="confirm-collect-payment-btn"
              type="submit"
              variant="primary"
              disabled={
                form.collectSubmitting ||
                scopeUnavailable ||
                typeof form.collectAmount !== 'number' ||
                form.collectAmount < 0
              }
              isLoading={form.collectSubmitting}
            >
              Collect & Issue Cash Memo
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Discard Unsaved Payment?"
        message="You have unsaved changes in the payment collection form. Discarding will close the form without recording any payment or issuing a Cash Memo."
        cancelLabel="Keep Editing"
        confirmLabel="Discard and Close"
        confirmVariant="danger"
        onCancel={cancelExit}
        onConfirm={confirmExit}
      />
    </>
  );
}
