'use client';

import React, { useState } from 'react';
import { UserCheck } from 'lucide-react';
import type {
  Commodity,
  Customer,
  Grn,
  InternalMovementRecord,
  RentPayment,
  TransferPaymentDecision,
  TransferSettlementDetails,
} from '@cold-storage/contracts';
import { Banner, Button, Modal } from '@/components/ui';
import { invalidateFacilityReadCaches } from '@/lib/api-cache';
import { requestApiJson } from '@/lib/api-response';
import { InternalMovementTransferTab } from './InternalMovementTransferTab';
import { TransferStep4Success } from './TransferStep4Success';
import { buildTransferPayload } from './internalMovementPayload.helper';
import type { TransferConfirmationArg, TransferRepackArg } from './transferPayload.helper';
import styles from './InternalMovementModal.module.css';

interface InternalMovementModalProps {
  grn: Grn;
  facilityId: string;
  customers: Customer[];
  commodities?: Commodity[];
  onClose: () => void;
  onSuccess: (updatedGrn: Grn) => void;
  onCustomerAdded?: () => void;
}

export function InternalMovementModal({
  grn,
  facilityId,
  customers,
  commodities,
  onClose,
  onSuccess,
  onCustomerAdded,
}: InternalMovementModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transferResult, setTransferResult] = useState<{
    grn: Grn;
    movement: InternalMovementRecord;
    payment?: RentPayment;
  } | null>(null);

  const handleRequestClose = () => {
    if (submitting) return;
    if (transferResult) {
      onSuccess(transferResult.grn);
    } else {
      onClose();
    }
  };

  const handleExecuteTransfer = async (
    newCustomerId: string,
    movementDate: string,
    reason: string,
    remarks?: string,
    paymentDecision?: TransferPaymentDecision,
    settlementDetails?: TransferSettlementDetails,
    confirmation?: TransferConfirmationArg,
    repack?: TransferRepackArg,
  ) => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await requestApiJson<{ grn?: Grn; movement?: InternalMovementRecord; payment?: RentPayment }>(
        `/api/facilities/${encodeURIComponent(facilityId)}/internal-movements/transfer-ownership`,
        {
          method: 'POST',
          jsonBody: buildTransferPayload(
            grn.id, newCustomerId, reason, remarks, movementDate,
            paymentDecision, settlementDetails, confirmation, repack,
          ),
        },
      );
      if (!data.grn) throw new Error('Ownership transfer failed');
      invalidateFacilityReadCaches(facilityId);
      if (data.movement) {
        setTransferResult({ grn: data.grn, movement: data.movement, payment: data.payment });
      } else {
        onSuccess(data.grn);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Ownership transfer failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={handleRequestClose}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <UserCheck size={18} aria-hidden="true" />
          <span>Transfer Ownership: {grn.grnNumber}</span>
        </div>
      }
      subtitle={`Customer: ${grn.customerName} • ${grn.commodityName} • Chamber ${grn.chamber}`}
      size="xl"
      footer={
        transferResult ? null : (
          <div className={styles.modalFooter}>
            <Button variant="outline" size="sm" onClick={handleRequestClose} disabled={submitting}>
              Cancel
            </Button>
          </div>
        )
      }
    >
      <div className={styles.modalContent}>
        {error && <Banner message={error} />}
        {transferResult ? (
          <TransferStep4Success
            facilityId={facilityId}
            grn={transferResult.grn}
            movement={transferResult.movement}
            payment={transferResult.payment}
            onDone={handleRequestClose}
          />
        ) : (
          <InternalMovementTransferTab
            currentGrn={grn}
            facilityId={facilityId}
            customers={customers}
            commodities={commodities}
            submitting={submitting}
            onExecuteTransfer={handleExecuteTransfer}
            onCustomerAdded={onCustomerAdded}
          />
        )}
      </div>
    </Modal>
  );
}
