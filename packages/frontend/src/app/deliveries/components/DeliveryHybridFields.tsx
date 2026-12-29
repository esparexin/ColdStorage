import React from 'react';
import { Input } from '@/components/ui';
import type { GrnWithdrawal } from '../types';
import pageStyles from '../page.module.css';
import styles from './DeliveryBagCompositionFields.module.css';

export interface DeliveryHybridFieldsProps {
  availableTotal: number;
  withdrawal: GrnWithdrawal;
  bagsError?: string;
  onQuantityChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  showSeasonalRate?: boolean;
  showMonthlyRate?: boolean;
  seasonalBagPrice?: number | '';
  monthlyBagPrice?: number | '';
  manualBagPrice?: number | '';
  onRateInput: (fn?: (v: number | '') => void) => (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSeasonalBagPriceChange?: (value: number | '') => void;
  onMonthlyBagPriceChange?: (value: number | '') => void;
  onManualBagPriceChange?: (value: number | '') => void;
  fieldErrors: Record<string, string>;
  remainingStock: number;
}

export function DeliveryHybridFields({
  availableTotal, withdrawal, bagsError, onQuantityChange, showSeasonalRate, showMonthlyRate,
  seasonalBagPrice, monthlyBagPrice, manualBagPrice, onRateInput,
  onSeasonalBagPriceChange, onMonthlyBagPriceChange, onManualBagPriceChange,
  fieldErrors, remainingStock,
}: DeliveryHybridFieldsProps) {
  const gridClass = showSeasonalRate && showMonthlyRate ? styles.hybridGrid4 : styles.hybridGrid3;

  return (
    <div className={gridClass}>
      <Input
        id="delivery-hybrid-quantity-bags"
        label="Hybrid Bags"
        rightAction={<span className={styles.rateText}>Total: {availableTotal}</span>}
        type="number"
        inputMode="numeric"
        min={1}
        max={availableTotal}
        placeholder="0"
        value={withdrawal.quantity ?? ''}
        error={bagsError}
        onChange={onQuantityChange}
      />

      {showSeasonalRate && (
        <Input
          id="delivery-seasonal-rate"
          label="Seasonal Rate"
          rightAction={<span className={styles.rateText}>₹/bag</span>}
          type="number"
          inputMode="decimal"
          step="0.01"
          min={0}
          placeholder="0.00"
          value={seasonalBagPrice ?? ''}
          readOnly={!onSeasonalBagPriceChange}
          error={fieldErrors.seasonalBagPrice}
          onChange={onRateInput(onSeasonalBagPriceChange)}
        />
      )}

      {showMonthlyRate && (
        <Input
          id="delivery-monthly-rate"
          label="Monthly Rate"
          rightAction={<span className={styles.rateText}>₹/bag</span>}
          type="number"
          inputMode="decimal"
          step="0.01"
          min={0}
          placeholder="0.00"
          value={monthlyBagPrice ?? ''}
          readOnly={!onMonthlyBagPriceChange}
          error={fieldErrors.monthlyBagPrice}
          onChange={onRateInput(onMonthlyBagPriceChange)}
        />
      )}

      {!showSeasonalRate && !showMonthlyRate && (
        <Input
          id="delivery-bag-price"
          label="Each Bag Price"
          rightAction={<span className={styles.rateText}>₹/bag</span>}
          type="number"
          inputMode="decimal"
          step="0.01"
          min={0}
          placeholder="0.00"
          value={manualBagPrice ?? ''}
          readOnly={!onManualBagPriceChange}
          error={fieldErrors.bagPrice}
          onChange={onRateInput(onManualBagPriceChange)}
        />
      )}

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
