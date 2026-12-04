'use client';

import React from 'react';
import { DollarSign } from 'lucide-react';
import type { TransferPaymentDecision } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import styles from './InternalMovementModal.module.css';

export interface MovementSettlementProps {
  pendingAmount: number;
  decision: TransferPaymentDecision;
  onDecisionChange: (d: TransferPaymentDecision) => void;
  disabled?: boolean;
  transfereeOrTargetName?: string;
  forceShowDecision?: boolean;
  decisionHint?: string;
  isTransfer?: boolean;
}

export function MovementSettlementDecisionSection({
  pendingAmount, decision, onDecisionChange, disabled = false,
  transfereeOrTargetName, forceShowDecision = false, decisionHint,
}: MovementSettlementProps) {
  const carryForwardTarget = transfereeOrTargetName ? `(${transfereeOrTargetName})` : '';
  const showOptions = pendingAmount > 0 || forceShowDecision;
  const options = [
    {
      value: 'AGREED_PENDING' as const,
      ariaLabel: 'Pay Later (Bill New Customer)',
      title: 'Pay Later',
      badge: 'Bill New Customer',
      badgeVariant: 'neutral' as const,
      desc: `Rent bill is generated against the new customer ${carryForwardTarget}. Payment is collected from the new customer after the transfer.`,
      isSettleCard: false,
    },
    {
      value: 'SETTLE_NOW' as const,
      ariaLabel: 'Settle Now (Bill Old Customer)',
      title: 'Settle Now',
      badge: 'Bill Old Customer',
      badgeVariant: 'primary' as const,
      desc: 'Rent bill is generated against the old customer. Payment is collected from the old customer after the transfer.',
      isSettleCard: true,
    },
  ];

  return (
    <div className={styles.compactCard}>
      <div className={styles.cardHeader}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1-5)' }}>
          <DollarSign size={14} aria-hidden="true" />
          <span>Rent Settlement Decision</span>
        </span>
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-primary-text)', fontWeight: 'var(--font-bold)' }}>
          {pendingAmount > 0
            ? `Outstanding Balance: ₹${pendingAmount.toLocaleString('en-IN')}`
            : forceShowDecision
              ? 'Old-Bags Repack Settlement'
              : 'Fully Settled (₹0 due)'}
        </span>
      </div>

      {showOptions ? (
        <>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
            {decisionHint ?? `Choose how to resolve the unpaid liability of ₹${pendingAmount.toLocaleString('en-IN')}:`}
          </div>
          <div className={styles.decisionGrid}>
            {options.map((opt) => {
              const selected = decision === opt.value;
              return (
                <div
                  key={opt.value}
                  className={`${styles.decisionCard} ${selected ? styles.decisionCardSelected : ''} ${opt.isSettleCard && disabled ? styles.decisionCardDisabled : ''}`}
                  onClick={() => { if (!disabled) onDecisionChange(opt.value); }}
                  role="radio"
                  aria-checked={selected}
                  aria-disabled={opt.isSettleCard ? disabled : undefined}
                  tabIndex={opt.isSettleCard && disabled ? -1 : 0}
                >
                  <div className={styles.decisionHeader}>
                    <span className={styles.decisionTitle}>
                      <input type="radio" name="settlement-decision" aria-label={opt.ariaLabel} checked={selected} onChange={() => onDecisionChange(opt.value)} disabled={disabled} />
                      {opt.title}
                    </span>
                    <Badge variant={opt.badgeVariant}>{opt.badge}</Badge>
                  </div>
                  <div className={styles.decisionDesc}>{opt.desc}</div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className={styles.noticeBox} style={{ color: 'var(--color-success-text)', borderColor: 'var(--color-success)' }}>
          ✓ Stored rent is fully cleared. No payment settlement required.
        </div>
      )}
    </div>
  );
}
