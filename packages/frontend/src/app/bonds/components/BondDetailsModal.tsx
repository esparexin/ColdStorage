'use client';

import React from 'react';
import type { Grn } from '@cold-storage/contracts';
import { Badge, Button, Modal } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import { getLoanStatusDisplay } from '@/lib/loanStatusFormat';
import styles from '../page.module.css';

interface BondDetailsModalProps {
  selectedGrn: Grn;
  onClose: () => void;
}

export function BondDetailsModal({
  selectedGrn,
  onClose,
}: BondDetailsModalProps) {
  const loanDisplay = getLoanStatusDisplay(selectedGrn.loanStatus);
  const loanStatusLabel =
    selectedGrn.loanStatus === 'NOT_TAKEN' ? loanDisplay.label : loanDisplay.badgeLabel;
  const loanBadgeVariant = loanDisplay.variant;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Bond — ${selectedGrn.grnNumber}`}
      subtitle={`${selectedGrn.customerName} · ${selectedGrn.commodityName}`}
      size="md"
      footer={
        <Button variant="outline" onClick={onClose}>Close</Button>
      }
    >
      <div className={styles.modalBody}>
          <div className={styles.bondDetailView}>
            {/* Bond identity */}
            <div className={styles.bondSection}>
              <span className={styles.bondSectionLabel}>Bond / Lien Details</span>
              <dl className={styles.bondDl}>
                <dt>Customer</dt>
                <dd style={{ fontWeight: 'var(--font-semibold)' }}>{selectedGrn.customerName}</dd>

                <dt>GRN</dt>
                <dd>{selectedGrn.grnNumber}</dd>

                <dt>Commodity</dt>
                <dd>{selectedGrn.commodityName}</dd>

                <dt>Inward Date</dt>
                <dd>{formatDisplayDate(selectedGrn.date)}</dd>
              </dl>
            </div>

            <div className={styles.bondSection}>
              <span className={styles.bondSectionLabel}>Bond Reference</span>
              <dl className={styles.bondDl}>
                <dt>Bond #</dt>
                <dd style={{ fontWeight: 'var(--font-bold)', color: 'var(--color-primary-text)' }}>
                  {/* Bond # is not a stored duplicate: the GR Number is displayed here. */}
                  {selectedGrn.grnNumber}
                </dd>

                <dt>Chamber</dt>
                <dd>{selectedGrn.chamber}</dd>
              </dl>
            </div>

            <div className={styles.bondSection}>
              <span className={styles.bondSectionLabel}>Loan Status</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', paddingTop: 'var(--space-1)' }}>
                <Badge variant={loanBadgeVariant}>{loanStatusLabel}</Badge>
                {selectedGrn.loanTakenAt && (
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                    Loan taken: {formatDisplayDate(selectedGrn.loanTakenAt)}
                  </span>
                )}
                {selectedGrn.loanClearedAt && (
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                    Loan cleared: {formatDisplayDate(selectedGrn.loanClearedAt)}
                  </span>
                )}
                {selectedGrn.loanRemarks && (
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                    {selectedGrn.loanRemarks}
                  </span>
                )}
              </div>
            </div>

            {/* Settlement summary if cleared */}
            {selectedGrn.loanStatus === 'CLEARED' && selectedGrn.loanSettlementAmount != null && (
              <div className={styles.bondSection}>
                <span className={styles.bondSectionLabel}>Settlement</span>
                <dl className={styles.bondDl}>
                  <dt>Amount</dt>
                  <dd style={{ fontWeight: 'var(--font-bold)' }}>
                    ₹{selectedGrn.loanSettlementAmount.toLocaleString('en-IN')}
                  </dd>
                  {selectedGrn.loanSettlementMode && (
                    <>
                      <dt>Mode</dt>
                      <dd>{selectedGrn.loanSettlementMode}</dd>
                    </>
                  )}
                  {selectedGrn.loanSettlementUtr && (
                    <>
                      <dt>UTR / Reference</dt>
                      <dd>{selectedGrn.loanSettlementUtr}</dd>
                    </>
                  )}
                </dl>
              </div>
            )}

            {/* GRN Stock summary — referenced, not owned */}
            <div className={styles.bondSection}>
              <span className={styles.bondSectionLabel}>Related GRN Stock</span>
              <dl className={styles.bondDl}>
                <dt>Opening Stock</dt>
                <dd>{selectedGrn.bags.toLocaleString('en-IN')} Bags</dd>
                <dt>Current Balance</dt>
                <dd style={{ fontWeight: 'var(--font-semibold)' }}>
                  {(selectedGrn.closingBags ?? selectedGrn.bags).toLocaleString('en-IN')} Bags
                </dd>
                <dt>GRN Status</dt>
                <dd>
                  <Badge variant={selectedGrn.status === 'CLOSED' ? 'neutral' : 'warning'}>
                    {selectedGrn.status}
                  </Badge>
                </dd>
              </dl>
            </div>
          </div>
      </div>
    </Modal>
  );
}
