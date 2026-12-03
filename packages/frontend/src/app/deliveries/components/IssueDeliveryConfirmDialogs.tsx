'use client';

import React from 'react';
import { isHybridBagCategory } from '@cold-storage/contracts';
import { ConfirmDialog } from '@/components/ui';
import type { useCreateDeliveryForm } from '../hooks/useCreateDeliveryForm';
import { DeliveryConfirmSummary } from './DeliveryConfirmSummary';

interface IssueDeliveryConfirmDialogsProps {
  form: ReturnType<typeof useCreateDeliveryForm>;
  showConfirm: boolean;
  onCloseConfirm: () => void;
  showExitConfirm: boolean;
  onCancelExit: () => void;
  onConfirmExit: () => void;
}

export function IssueDeliveryConfirmDialogs({
  form,
  showConfirm,
  onCloseConfirm,
  showExitConfirm,
  onCancelExit,
  onConfirmExit,
}: IssueDeliveryConfirmDialogsProps) {
  return (
    <>
      {showConfirm && form.selectedGrn && (
        <ConfirmDialog
          isOpen={showConfirm}
          title="Confirm Outward Delivery"
          size="md"
          message={
            <DeliveryConfirmSummary
              customerName={form.selectedGrn.customerName}
              grnNumber={form.selectedGrn.grnNumber}
              chamber={form.selectedGrn.chamber}
              commodityName={form.selectedGrn.commodityName}
              bagType={isHybridBagCategory(form.bagCategory) ? 'Hybrid' : form.selectedGrn.bagType}
              totalBags={form.totalWithdrawingBags}
              smallBags={Number(form.withdrawal.smallBags || 0)}
              bigBags={Number(form.withdrawal.bigBags || 0)}
              outwardRent={form.outwardRent}
              hamaliRate={form.hamaliRate}
              currentCommodityHamaliRate={form.currentCommodityHamaliRate}
              vehicleNumber={form.createVehicleNumber}
              gpNumber={form.createGpNumber}
              originalBags={form.selectedGrn.bags}
              totalHamaliAmount={form.selectedGrn.hamaliAmount}
              inwardHamaliAlreadySettled={form.inwardHamaliAlreadySettled}
              priorDeliveredBags={
                form.grnSummary
                  ? Math.max(0, form.selectedGrn.bags - (form.grnSummary.availableSmallBags + form.grnSummary.availableBigBags))
                  : undefined
              }
            />
          }
          confirmLabel="Yes, Issue Delivery"
          confirmVariant="primary"
          isBusy={form.submitting}
          onCancel={onCloseConfirm}
          onConfirm={async () => {
            try {
              await form.handleSubmit({ preventDefault: () => {} } as React.FormEvent);
            } finally {
              onCloseConfirm();
            }
          }}
        />
      )}
      {showExitConfirm && (
        <ConfirmDialog
          isOpen={showExitConfirm}
          title="Unsaved Changes"
          message="Are you sure you want to go back? Any unsaved changes will be lost."
          cancelLabel="Stay on This Screen"
          confirmLabel="Yes, Go Back"
          confirmVariant="danger"
          confirmId="confirm-back-inward-btn"
          cancelId="cancel-back-inward-btn"
          onCancel={onCancelExit}
          onConfirm={onConfirmExit}
        />
      )}
    </>
  );
}
