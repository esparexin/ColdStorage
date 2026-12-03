'use client';

import React from 'react';
import { DollarSign } from 'lucide-react';
import type { PaymentMode, TransferPaymentDecision } from '@cold-storage/contracts';
import { Badge, Input, Select } from '@/components/ui';
import styles from './InternalMovementModal.module.css';

export interface MovementSettlementProps {
  pendingAmount: number;
  decision: TransferPaymentDecision;
  onDecisionChange: (d: TransferPaymentDecision) => void;
  settleAmount?: number;
  onSettleAmountChange?: (amount: number) => void;
  paymentMode?: PaymentMode;
  onPaymentModeChange?: (mode: PaymentMode) => void;
  disabled?: boolean;
  transfereeOrTargetName?: string;
  isTransfer?: boolean;
  isMultiSource?: boolean;
}

export function MovementSettlementDecisionSection({
  pendingAmount, decision, onDecisionChange, settleAmount = 0, onSettleAmountChange,
  paymentMode = 'Cash', onPaymentModeChange, disabled = false,
  transfereeOrTargetName, isTransfer = false, isMultiSource: _isMultiSource = false,
}: MovementSettlementProps) {
  const carryForwardTarget = transfereeOrTargetName ? `(${transfereeOrTargetName})` : '';
  const options = [
    {
      value: 'AGREED_PENDING' as const,
      ariaLabel: isTransfer ? 'Pay Later (Bill New Customer)' : 'Separate Pending Bills',
      title: isTransfer ? 'Pay Later' : 'Separate Pending Bills',
      badge: isTransfer ? 'Bill New Customer' : 'Separate Bills',
      badgeVariant: 'neutral' as const,
      desc: isTransfer
        ? `Rent bill is generated against the new customer ${carryForwardTarget}. Payment is collected from the new customer after the transfer.`
        : `Source GRN unpaid balance remains as a separate pending bill under Pending Dues. It will not reflect on target GRN ${carryForwardTarget}.`,
      isSettleCard: false,
    },
    {
      value: 'SETTLE_NOW' as const,
      ariaLabel: isTransfer ? 'Settle Now (Bill Old Customer)' : 'Pay Now',
      title: isTransfer ? 'Settle Now' : 'Pay Now',
      badge: isTransfer ? 'Bill Old Customer' : 'Settle Now',
      badgeVariant: 'primary' as const,
      desc: isTransfer
        ? 'Rent bill is generated against the old customer. Payment is collected from the old customer after the transfer.'
        : 'Clear the outstanding rent balance now. Official payment receipt(s) will be generated immediately.',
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
          {pendingAmount > 0 ? `Outstanding Balance: ₹${pendingAmount.toLocaleString('en-IN')}` : 'Fully Settled (₹0 due)'}
        </span>
      </div>

      {pendingAmount > 0 ? (
        <>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
            Choose how to resolve the unpaid liability of ₹{pendingAmount.toLocaleString('en-IN')}:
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
          {!isTransfer && decision === 'SETTLE_NOW' && (
            <div className={styles.paymentBox}>
              <div style={{ fontWeight: 'var(--font-bold)', fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)' }}>
                Inline Rent Collection Details
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
                <div>
                  <label htmlFor="settle-amount-input" className={styles.inputLabel}>Amount to Settle (₹) *</label>
                  <Input
                    id="settle-amount-input" type="number" min={1} max={pendingAmount} value={settleAmount}
                    onChange={(e) => onSettleAmountChange?.(e.target.value !== '' ? parseFloat(e.target.value) : 0)}
                    disabled={disabled} required
                  />
                </div>
                <div>
                  <label htmlFor="settle-payment-mode" className={styles.inputLabel}>Payment Mode *</label>
                  <Select id="settle-payment-mode" value={paymentMode} onChange={(e) => onPaymentModeChange?.(e.target.value as PaymentMode)} disabled={disabled}>
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                  </Select>
                </div>
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-primary-text)' }}>
                ✓ Official rent payment receipt will be generated for ₹{settleAmount} via {paymentMode}.
              </div>
            </div>
          )}
        </>
      ) : (
        <div className={styles.noticeBox} style={{ color: 'var(--color-success-text)', borderColor: 'var(--color-success)' }}>
          ✓ Stored rent is fully cleared. No payment settlement required.
        </div>
      )}
    </div>
  );
}
