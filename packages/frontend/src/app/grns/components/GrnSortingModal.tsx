'use client';

import React from 'react';
import type { Commodity, Grn } from '@cold-storage/contracts';
import { Button, Modal } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useGrnSortingWorkflow } from '../hooks/useGrnSortingWorkflow';
import { GrnSortingHeader } from './GrnSortingHeader';
import { GrnSortingStep1Confirm } from './GrnSortingStep1Confirm';
import { GrnSortingStep2Repack } from './GrnSortingStep2Repack';
import { GrnSortingStep2Success } from './GrnSortingStep2Success';
import styles from './GrnSortingModal.module.css';

export interface GrnSortingModalProps {
  facilityId: string;
  grn: Grn;
  commodities?: Commodity[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedGrn: Grn) => void;
}

export function GrnSortingModal({
  facilityId,
  grn,
  commodities = [],
  isOpen,
  onClose,
  onSuccess,
}: GrnSortingModalProps) {
  const {
    currentGrn,
    activeStep,
    setActiveStep,
    sortingResult,
    repackResult,
    submitting,
    apiError,
    handleConfirmAndBill,
    handleExecuteRepack,
    handleClose,
  } = useGrnSortingWorkflow(facilityId, grn, onClose, onSuccess);

  if (!isOpen) return null;

  const commodity = commodities.find((c) => c.id === currentGrn.commodityId) ?? null;
  const availableBags = currentGrn.closingBags ?? currentGrn.bags;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={`Sorting & Repacking Workflow: GRN ${currentGrn.grnNumber}`}
      subtitle={`Customer: ${currentGrn.customerName} • Commodity: ${currentGrn.commodityName}`}
      size="lg"
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          <Button variant="outline" size="sm" onClick={handleClose} disabled={submitting}>
            {sortingResult?.isSortingComplete ? 'Done / Close' : 'Cancel / Close'}
          </Button>
        </div>
      }
    >
      <div className={styles.modalContainer}>
        {apiError && <Banner message={apiError} id="grn-sorting-api-error" />}

        <GrnSortingHeader
          currentGrn={currentGrn}
          activeStep={activeStep}
          sortingResult={sortingResult}
          availableBags={availableBags}
        />

        {repackResult ? (
          <GrnSortingStep2Success
            facilityId={facilityId}
            repackResult={repackResult}
            onDone={handleClose}
          />
        ) : activeStep === 1 ? (
          <GrnSortingStep1Confirm
            facilityId={facilityId}
            grn={currentGrn}
            commodity={commodity}
            submitting={submitting}
            onConfirmAndBill={handleConfirmAndBill}
            sortingResult={sortingResult}
            onFinishSorting={handleClose}
            onProceedToRepack={() => setActiveStep(2)}
          />
        ) : (
          <GrnSortingStep2Repack
            grn={currentGrn}
            commodity={commodity}
            submitting={submitting}
            onExecuteRepack={handleExecuteRepack}
            onBack={() => setActiveStep(1)}
          />
        )}
      </div>
    </Modal>
  );
}
