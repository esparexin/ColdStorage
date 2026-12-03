'use client';

import React from 'react';
import { Input } from '@/components/ui';

interface TransferHybridRateFieldsProps {
  isConfirmed: boolean;
  remainingBags: number;
  showSeasonalRate: boolean;
  showMonthlyRate: boolean;
  sourceBagPrice: number | '';
  onPriceChange: (v: number | '') => void;
  sourceSeasonalBagPrice?: number | '';
  onSeasonalPriceChange?: (v: number | '') => void;
  sourceMonthlyBagPrice?: number | '';
  onMonthlyPriceChange?: (v: number | '') => void;
  disabled?: boolean;
}

export function TransferHybridRateFields({
  isConfirmed,
  remainingBags,
  showSeasonalRate,
  showMonthlyRate,
  sourceBagPrice,
  onPriceChange,
  sourceSeasonalBagPrice,
  onSeasonalPriceChange,
  sourceMonthlyBagPrice,
  onMonthlyPriceChange,
  disabled,
}: TransferHybridRateFieldsProps) {
  return (
    <>
      {!isConfirmed && (
        <Input
          id="transfer-hybrid-quantity-bags"
          label="Hybrid Bags"
          type="number"
          value={remainingBags}
          readOnly
          disabled={disabled}
          aria-label="Hybrid Bags (read-only)"
          title="Confirmed Hybrid quantity matches total available stock"
        />
      )}
      {showSeasonalRate && (
        <Input
          id="transfer-seasonal-rate"
          label="Seasonal Rate (₹/bag)"
          type="number"
          min={0}
          placeholder="0.00"
          value={sourceSeasonalBagPrice ?? ''}
          onChange={(e) => onSeasonalPriceChange?.(e.target.value === '' ? '' : Number(e.target.value))}
          disabled={disabled}
        />
      )}
      {showMonthlyRate && (
        <Input
          id="transfer-monthly-rate"
          label="Monthly Rate (₹/bag)"
          type="number"
          min={0}
          placeholder="0.00"
          value={sourceMonthlyBagPrice ?? ''}
          onChange={(e) => onMonthlyPriceChange?.(e.target.value === '' ? '' : Number(e.target.value))}
          disabled={disabled}
        />
      )}
      {!showSeasonalRate && !showMonthlyRate && (
        <Input
          id="transfer-bag-price"
          label="Each Bag Price (₹)"
          type="number"
          min={0}
          placeholder="0.00"
          value={sourceBagPrice}
          onChange={(e) => onPriceChange(e.target.value === '' ? '' : Number(e.target.value))}
          disabled={disabled}
        />
      )}
    </>
  );
}
