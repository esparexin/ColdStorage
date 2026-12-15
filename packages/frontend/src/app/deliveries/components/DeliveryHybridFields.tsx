import React from 'react';
import type { GrnWithdrawal } from '../types';
import pageStyles from '../page.module.css';
import styles from './DeliveryBagCompositionFields.module.css';

export interface DeliveryHybridFieldsProps {
  availableTotal: number;
  withdrawal: GrnWithdrawal;
  bagsError?: string;
  onQuantityChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  manualBagPrice?: number | '';
  onRateInput: (fn?: (v: number | '') => void) => (e: React.ChangeEvent<HTMLInputElement>) => void;
  onManualBagPriceChange?: (value: number | '') => void;
  fieldErrors: Record<string, string>;
  remainingStock: number;
}

function HybridRateField(props: {
  id: string;
  errorId: string;
  label: string;
  value?: number | '';
  error?: string;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
}) {
  const { id, errorId, label, value, error, onChange } = props;
  return (
    <div className={pageStyles.fieldGroup}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={styles.labelTitle}>{label}</label>
      </div>
      <input
        id={id} type="number" inputMode="decimal" min={0} placeholder="0.00"
        className={`${pageStyles.fieldInput} ${error ? styles.inputError : ''}`}
        value={value ?? ''} aria-label={label} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
        readOnly={!onChange} onChange={onChange}
      />
      {error && <span id={errorId} className={styles.fieldErrorText} role="alert">{error}</span>}
    </div>
  );
}

export function DeliveryHybridFields({
  availableTotal, withdrawal, bagsError, onQuantityChange,
  manualBagPrice, onRateInput,
  onManualBagPriceChange,
  fieldErrors, remainingStock,
}: DeliveryHybridFieldsProps) {

  return (
    <div className={styles.hybridGrid3}>
      <div className={pageStyles.fieldGroup}>
        <div className={styles.labelRow}>
          <label htmlFor="delivery-hybrid-quantity-bags" className={styles.labelTitle}>Hybrid Bags</label>
          <span className={styles.rateText}>Total: {availableTotal}</span>
        </div>
        <input
          id="delivery-hybrid-quantity-bags" type="number" inputMode="numeric" min={1} max={availableTotal}
          placeholder="0" className={`${pageStyles.fieldInput} ${bagsError ? styles.inputError : ''}`}
          value={withdrawal.quantity ?? ''} aria-invalid={Boolean(bagsError)}
          aria-describedby={bagsError ? 'delivery-hybrid-quantity-error' : undefined}
          onChange={onQuantityChange}
        />
        {bagsError && (
          <span id="delivery-hybrid-quantity-error" className={styles.fieldErrorText} role="alert">{bagsError}</span>
        )}
      </div>

      <HybridRateField
          id="delivery-bag-price" errorId="delivery-bag-price-error" label="Each Bag Price (₹)"
          value={manualBagPrice} error={fieldErrors.bagPrice} onChange={onManualBagPriceChange && onRateInput(onManualBagPriceChange)}
      />

      <div className={pageStyles.fieldGroup}>
        <div className={styles.labelRow}>
          <span className={styles.labelTitle}>Bal. Bags</span>
        </div>
        <div className={styles.balanceDisplay} id="delivery-balance-bags-display">
          <span className={styles.balanceText}>
            {remainingStock.toLocaleString('en-IN')} / {availableTotal.toLocaleString('en-IN')}
          </span>
        </div>
      </div>
    </div>
  );
}
