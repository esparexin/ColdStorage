'use client';

import React from 'react';
import {
  CANONICAL_BAG_RATES,
  deriveHybridRateVisibility,
  isHybridBagCategory,
  type BagType,
  type RentType,
} from '@cold-storage/contracts';
import { Input, Select } from '@/components/ui';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import styles from './MergeBagTypeFields.module.css';

interface MergeBagTypeFieldsProps {
  idPrefix?: string;
  value: BagConfirmationValue;
  onChange: (patch: Partial<BagConfirmationValue>) => void;
  totalMovedBags: number;
  rentType: RentType;
  inwardDate: Date | string;
  movementDate: string;
  submitting: boolean;
  rates: { small: number; big: number };
  sourceBagType?: BagType;
  disabled?: boolean;
  isConfirmed?: boolean;
}

export function MergeBagTypeFields({
  idPrefix = 'merge',
  value,
  onChange,
  totalMovedBags,
  rentType,
  inwardDate,
  movementDate,
  submitting,
  rates,
  sourceBagType,
  disabled = false,
  isConfirmed = false,
}: MergeBagTypeFieldsProps) {
  const isHybrid = value.category === 'Hybrid' || (value.category !== 'S/B' && (isHybridBagCategory(sourceBagType) || isHybridBagCategory(value.category)));
  const visibility = deriveHybridRateVisibility({ rentType, inwardDate, deliveryDate: movementDate });

  const smallRate = typeof rates?.small === 'number' && rates.small > 0 ? rates.small : CANONICAL_BAG_RATES.Seasonal.small;
  const bigRate = typeof rates?.big === 'number' && rates.big > 0 ? rates.big : CANONICAL_BAG_RATES.Seasonal.big;

  const smallQty = typeof value.smallBags === 'number' ? value.smallBags : 0;
  const bigQty = typeof value.bigBags === 'number' ? value.bigBags : 0;
  const remainingStock = Math.max(0, totalMovedBags - (smallQty + bigQty));

  const maxAllowedSmall = Math.max(0, totalMovedBags - bigQty);
  const maxAllowedBig = Math.max(0, totalMovedBags - smallQty);

  const handleBagTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const isNextHybrid = e.target.value === 'Hybrid';
    onChange({
      category: isNextHybrid ? 'Hybrid' : 'S/B',
      quantity: totalMovedBags,
      smallBags: isNextHybrid ? totalMovedBags : '',
      bigBags: isNextHybrid ? 0 : '',
      confirmedSmallBags: isNextHybrid ? totalMovedBags : '',
      confirmedBigBags: isNextHybrid ? 0 : '',
      seasonalBagPrice: isNextHybrid && isHybrid ? value.seasonalBagPrice : '',
      monthlyBagPrice: isNextHybrid && isHybrid ? value.monthlyBagPrice : '',
      bagPrice: isNextHybrid && isHybrid ? value.bagPrice : '',
    });
  };

  const handleSplitChange = (side: 'small' | 'big') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.trim();
    if (!raw) {
      if (side === 'small') onChange({ smallBags: '', confirmedSmallBags: '' });
      else onChange({ bigBags: '', confirmedBigBags: '' });
      return;
    }
    const parsed = parseInt(raw, 10);
    if (!isNaN(parsed) && parsed >= 0) {
      const allowed = side === 'small' ? maxAllowedSmall : maxAllowedBig;
      const clamped = Math.min(parsed, allowed);
      if (side === 'small') {
        const remaining = totalMovedBags - clamped;
        const autoBig = clamped === totalMovedBags ? 0 : (typeof value.bigBags === 'number' ? Math.min(value.bigBags, remaining) : '');
        onChange({
          category: 'S/B', quantity: totalMovedBags,
          smallBags: clamped, confirmedSmallBags: clamped,
          bigBags: autoBig, confirmedBigBags: autoBig,
          seasonalBagPrice: '', monthlyBagPrice: '', bagPrice: '',
        });
      } else {
        const remaining = totalMovedBags - clamped;
        const autoSmall = clamped === totalMovedBags ? 0 : (typeof value.smallBags === 'number' ? Math.min(value.smallBags, remaining) : '');
        onChange({
          category: 'S/B', quantity: totalMovedBags,
          bigBags: clamped, confirmedBigBags: clamped,
          smallBags: autoSmall, confirmedSmallBags: autoSmall,
          seasonalBagPrice: '', monthlyBagPrice: '', bagPrice: '',
        });
      }
    }
  };

  const handlePriceInput = (field: 'seasonalBagPrice' | 'monthlyBagPrice' | 'bagPrice') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.trim();
    if (!raw) { onChange({ [field]: '' }); return; }
    const parsed = parseFloat(raw);
    if (!isNaN(parsed) && parsed >= 0) {
      if (field === 'seasonalBagPrice') onChange({ seasonalBagPrice: parsed, bagPrice: parsed });
      else onChange({ [field]: parsed });
    }
  };

  const isDisabled = submitting || disabled;
  const isBagTypeLocked = isDisabled || Boolean(isConfirmed);

  if (isHybrid) {
    const isMultiRate = visibility.showSeasonalRate && visibility.showMonthlyRate;
    return (
      <div className={isMultiRate ? styles.rowLayout5 : styles.rowLayout4}>
        <Select id={`${idPrefix}-bag-type-hybrid-select`} label="Bag Type" value={isHybrid ? 'Hybrid' : 'S/B'} onChange={handleBagTypeChange} disabled={isBagTypeLocked}>
          <option value="S/B">S/B (Small &amp; Big)</option>
          <option value="Hybrid">Hybrid</option>
        </Select>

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

        {visibility.showSeasonalRate && (
          <Input
            id={`${idPrefix}-seasonal-rate`}
            label="Seasonal Rate"
            rightAction={<span className={styles.rateText}>₹/bag</span>}
            type="number"
            min={0}
            placeholder="0.00"
            value={value.seasonalBagPrice}
            onChange={handlePriceInput('seasonalBagPrice')}
            disabled={isDisabled}
            required
          />
        )}

        {visibility.showMonthlyRate && (
          <Input
            id={`${idPrefix}-monthly-rate`}
            label="Monthly Rate"
            rightAction={<span className={styles.rateText}>₹/bag</span>}
            type="number"
            min={0}
            placeholder="0.00"
            value={value.monthlyBagPrice}
            onChange={handlePriceInput('monthlyBagPrice')}
            disabled={isDisabled}
            required
          />
        )}

        {!visibility.showSeasonalRate && !visibility.showMonthlyRate && (
          <Input
            id={`${idPrefix}-bag-price`}
            label="Each Bag Price"
            rightAction={<span className={styles.rateText}>₹/bag</span>}
            type="number"
            min={0}
            placeholder="0.00"
            value={value.bagPrice}
            onChange={handlePriceInput('bagPrice')}
            disabled={isDisabled}
            required
          />
        )}

        <div className={styles.fieldCol}>
          <div className={styles.labelRow}>
            <span className={styles.labelTitle}>Bal. Bags</span>
          </div>
          <div className={styles.balanceDisplay} id={`${idPrefix}-balance-hybrid-display`}>
            <span className={styles.balanceText}>0 / {totalMovedBags}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.rowLayout4}>
      <Select id={`${idPrefix}-bag-type-sb-select`} label="Bag Type" value={isHybrid ? 'Hybrid' : 'S/B'} onChange={handleBagTypeChange} disabled={isBagTypeLocked}>
        <option value="S/B">S/B (Small &amp; Big)</option>
        <option value="Hybrid">Hybrid</option>
      </Select>

      <Input
        id={`${idPrefix}-small-bags`}
        label="Small Bags"
        rightAction={<span className={styles.rateText}>₹{smallRate}/bag</span>}
        type="number"
        min={0}
        max={maxAllowedSmall}
        placeholder="0"
        value={value.smallBags !== '' && value.smallBags !== undefined ? value.smallBags : ''}
        onChange={handleSplitChange('small')}
        disabled={isBagTypeLocked}
        readOnly={Boolean(isConfirmed)}
        required
      />

      <Input
        id={`${idPrefix}-big-bags`}
        label="Big Bags"
        rightAction={<span className={styles.rateText}>₹{bigRate}/bag</span>}
        type="number"
        min={0}
        max={maxAllowedBig}
        placeholder="0"
        value={value.bigBags !== '' && value.bigBags !== undefined ? value.bigBags : ''}
        onChange={handleSplitChange('big')}
        disabled={isBagTypeLocked}
        readOnly={Boolean(isConfirmed)}
        required
      />

      <div className={styles.fieldCol}>
        <div className={styles.labelRow}>
          <span className={styles.labelTitle}>Bal. Bags</span>
        </div>
        <div className={styles.balanceDisplay} id={`${idPrefix}-balance-sb-display`}>
          <span className={styles.balanceText}>
            {remainingStock} / {totalMovedBags}
          </span>
        </div>
      </div>
    </div>
  );
}
