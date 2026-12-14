'use client';

import React from 'react';
import type { DeliveryChallan } from '@cold-storage/contracts';
import { Select } from '@/components/ui';
import styles from '../page.module.css';

interface CollectPaymentScopeFieldsProps {
  unsettledDeliveries: DeliveryChallan[];
  consolidatedCount: number;
  canConsolidate: boolean;
  consolidatedGrandTotal: number;
  selectedDeliveryId: string;
  onSelectDelivery: (deliveryId: string) => void;
  notice: string | null;
  targetRemainingBalance: number;
  pendingAfterPayment: number;
  collectAmount: number | '';
  readOnly: boolean;
  setCollectAmount: (value: number | '') => void;
  collectError: string | null;
}

export function CollectPaymentScopeFields({
  unsettledDeliveries,
  consolidatedCount,
  canConsolidate,
  consolidatedGrandTotal,
  selectedDeliveryId,
  onSelectDelivery,
  notice,
  targetRemainingBalance,
  pendingAfterPayment,
  collectAmount,
  readOnly,
  setCollectAmount,
  collectError,
}: CollectPaymentScopeFieldsProps) {
  return (
    <>
      {unsettledDeliveries.length > 0 && (
        <Select
          id="collect-delivery-select"
          label="Settlement Scope"
          value={selectedDeliveryId}
          onChange={(e) => onSelectDelivery(e.target.value)}
        >
          {canConsolidate && (
            <option value="">
              Consolidated Settlement: Settle All {consolidatedCount} Pending Bills (₹{consolidatedGrandTotal.toLocaleString('en-IN')})
            </option>
          )}
          {unsettledDeliveries.map((d) => (
            <option key={d.id} value={d.id}>
              Single Bill: {d.challanNumber}
              {d.gpNumber ? ` (${d.gpNumber})` : ''} · {d.totalBags} bags · ₹
              {(d.rentRemainingBalance ?? d.rentCharge ?? 0).toLocaleString('en-IN')} Due
            </option>
          ))}
        </Select>
      )}

      {notice && (
        <div
          style={{
            padding: 'var(--space-2)',
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-secondary)',
            background: 'var(--color-surface-2)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--color-border)',
          }}
        >
          {notice}
        </div>
      )}

      <div className={styles.fieldGroup}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label htmlFor="collect-amount" className={styles.fieldLabel}>
            Payment Amount (₹) *
          </label>
          {!readOnly && targetRemainingBalance > 0 && (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
              Pending After Payment: ₹{pendingAfterPayment.toLocaleString('en-IN')}
            </span>
          )}
        </div>
        <input
          id="collect-amount"
          type="number"
          min={0}
          max={targetRemainingBalance > 0 ? targetRemainingBalance : undefined}
          step="0.01"
          required
          disabled={targetRemainingBalance === 0}
          readOnly={readOnly}
          className={styles.fieldInput}
          placeholder={
            targetRemainingBalance === 0 ? 'No outstanding dues' : 'Enter amount received'
          }
          value={collectAmount}
          aria-invalid={Boolean(collectError)}
          aria-describedby={collectError ? 'collect-error' : undefined}
          onChange={(e) =>
            setCollectAmount(e.target.value !== '' ? parseFloat(e.target.value) : '')
          }
          onKeyDown={(e) => {
            if (e.key === 'Backspace' || e.key === 'Delete') e.stopPropagation();
          }}
        />
      </div>
    </>
  );
}
