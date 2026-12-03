'use client';

import React from 'react';
import { Input } from '@/components/ui';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import styles from './MergeBagTypeFields.module.css';

interface MergeHybridBagInputsProps {
  idPrefix: string;
  totalMovedBags: number;
  value: BagConfirmationValue;
  isDisabled: boolean;
  showSeasonalRate: boolean;
  showMonthlyRate: boolean;
  onPriceInput: (
    field: 'seasonalBagPrice' | 'monthlyBagPrice' | 'bagPrice',
  ) => (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export function MergeHybridBagInputs({
  idPrefix,
  totalMovedBags,
  value,
  isDisabled,
  showSeasonalRate,
  showMonthlyRate,
  onPriceInput,
}: MergeHybridBagInputsProps) {
  return (
    <>
      <Input
        id={`${idPrefix}-hybrid-quantity-bags`}
        label="Hybrid Bags"
        rightAction={<span className={styles.rateText}>Total: {totalMovedBags}</span>}
        type="number"
        value={totalMovedBags}
        readOnly
        aria-label="Hybrid Bags (read-only)"
        disabled={isDisabled}
      />

      {showSeasonalRate && (
        <Input
          id={`${idPrefix}-seasonal-rate`}
          label="Seasonal Rate"
          rightAction={<span className={styles.rateText}>₹/bag</span>}
          type="number"
          min={0}
          placeholder="0.00"
          value={value.seasonalBagPrice}
          onChange={onPriceInput('seasonalBagPrice')}
          disabled={isDisabled}
          required
        />
      )}

      {showMonthlyRate && (
        <Input
          id={`${idPrefix}-monthly-rate`}
          label="Monthly Rate"
          rightAction={<span className={styles.rateText}>₹/bag</span>}
          type="number"
          min={0}
          placeholder="0.00"
          value={value.monthlyBagPrice}
          onChange={onPriceInput('monthlyBagPrice')}
          disabled={isDisabled}
          required
        />
      )}

      {!showSeasonalRate && !showMonthlyRate && (
        <Input
          id={`${idPrefix}-bag-price`}
          label="Each Bag Price"
          rightAction={<span className={styles.rateText}>₹/bag</span>}
          type="number"
          min={0}
          placeholder="0.00"
          value={value.bagPrice}
          onChange={onPriceInput('bagPrice')}
          disabled={isDisabled}
          required
        />
      )}
    </>
  );
}
