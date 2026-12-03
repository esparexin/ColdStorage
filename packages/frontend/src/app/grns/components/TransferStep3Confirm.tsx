'use client';

import React from 'react';
import { UserCheck } from 'lucide-react';
import type { Customer, Grn, OutwardBagCategory, TransferPaymentDecision } from '@cold-storage/contracts';
import { isHybridBagCategory } from '@cold-storage/contracts';
import { Badge, Input } from '@/components/ui';
import { WizardStepActions } from './WizardStepActions';
import { buildTransferOverviewRows } from './transferStep3Summary.helper';
import styles from './InternalMovementModal.module.css';

interface TransferStep3ConfirmProps {
  currentGrn: Grn;
  selectedNewCustomer?: Customer;
  remainingBags: number;
  confirmedSmallBags?: number | '';
  confirmedBigBags?: number | '';
  sourceBagCategory: OutwardBagCategory | '';
  destinationChamber?: string;
  hamaliRate?: number | null;
  hamaliAmount?: number;
  assessedRent: number;
  totalPaid: number;
  effectiveDue: number;
  decision: TransferPaymentDecision;
  movementDate: string;
  reason: string;
  onReasonChange: (r: string) => void;
  remarks: string;
  onRemarksChange: (r: string) => void;
  submitting: boolean;
  onBack: () => void;
}

export function TransferStep3Confirm(props: TransferStep3ConfirmProps) {
  const {
    currentGrn, selectedNewCustomer, remainingBags, confirmedSmallBags, confirmedBigBags,
    sourceBagCategory, destinationChamber, hamaliRate, hamaliAmount, assessedRent,
    totalPaid, effectiveDue, decision, movementDate, reason, onReasonChange,
    remarks, onRemarksChange, submitting, onBack,
  } = props;
  const isHybrid = isHybridBagCategory(sourceBagCategory) || isHybridBagCategory(currentGrn.bagType);
  const resolvedChamber = destinationChamber || currentGrn.chamber;
  const overviewRows = buildTransferOverviewRows({
    currentGrn,
    newCustomerName: selectedNewCustomer?.name,
    remainingBags,
    confirmedSmallBags,
    confirmedBigBags,
    isHybrid,
    resolvedChamber,
    hamaliRate,
    hamaliAmount,
    assessedRent,
    totalPaid,
    effectiveDue,
    decision,
    movementDate,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <div className={styles.reviewGrid}>
        <div className={styles.compactCard}>
          <div className={styles.cardHeader}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1-5)' }}>
              <UserCheck size={14} aria-hidden="true" />
              <span>Transfer Overview</span>
            </span>
            <Badge variant="primary">Transfer</Badge>
          </div>

          {overviewRows.map((row) => (
            <div
              key={row.label}
              className={styles.detailRow}
              style={row.dashedTop ? { borderTop: '1px dashed var(--color-border)', paddingTop: 'var(--space-1)' } : undefined}
            >
              <span className={styles.detailLabel}>{row.label}</span>
              <span
                className={styles.detailValue}
                style={{
                  ...(row.primaryValue ? { color: 'var(--color-primary-text)' } : undefined),
                  ...(row.boldValue ? { fontWeight: 'var(--font-bold)' } : undefined),
                }}
              >
                {row.badgeVariant ? <Badge variant={row.badgeVariant}>{row.value}</Badge> : row.value}
              </span>
            </div>
          ))}
        </div>

        <div className={styles.compactCard}>
          <div className={styles.cardHeader}>
            <span>Governance & Audit</span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-danger-text)' }}>*Required</span>
          </div>

          <Input
            id="transfer-reason"
            label="Audit Reason (min 5 chars)"
            placeholder="e.g. Sale of lot / Farmer transfer"
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            disabled={submitting}
            required
          />

          <div className={styles.formSection}>
            <label htmlFor="transfer-remarks" className={styles.inputLabel}>Additional Remarks (Optional)</label>
            <textarea
              id="transfer-remarks"
              aria-label="Additional Remarks"
              rows={2}
              className={styles.textarea}
              placeholder="Internal notes..."
              value={remarks}
              onChange={(e) => onRemarksChange(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className={styles.noticeBox}>
            New owner must clear all outstanding GRN obligations prior to dispatch/delivery.
          </div>
        </div>
      </div>

      <WizardStepActions
        onBack={onBack}
        backLabel="Back to Rent & Dues"
        isSubmitStep
        submitLabel="Transfer Ownership"
        submitting={submitting}
      />
    </div>
  );
}
