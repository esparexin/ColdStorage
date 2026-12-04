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
import {
  buildBagSplitPatch,
  buildBagTypeChangePatch,
  buildHybridPricePatch,
} from './mergeBagTypeFields.helper';
import { MergeHybridBagInputs } from './MergeHybridBagInputs';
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
  defaultHybridRates?: {
    bagPrice?: number | '';
    seasonalBagPrice?: number | '';
    monthlyBagPrice?: number | '';
  };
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
  defaultHybridRates,
}: MergeBagTypeFieldsProps) {
  const isHybrid =
    value.category === 'Hybrid' ||
    (value.category !== 'S/B' && (isHybridBagCategory(sourceBagType) || isHybridBagCategory(value.category)));
  const visibility = deriveHybridRateVisibility({ rentType, inwardDate, deliveryDate: movementDate });

  const smallRate = typeof rates?.small === 'number' && rates.small > 0 ? rates.small : CANONICAL_BAG_RATES.Seasonal.small;
  const bigRate = typeof rates?.big === 'number' && rates.big > 0 ? rates.big : CANONICAL_BAG_RATES.Seasonal.big;

  const smallQty = typeof value.smallBags === 'number' ? value.smallBags : 0;
  const bigQty = typeof value.bigBags === 'number' ? value.bigBags : 0;
  const remainingStock = Math.max(0, totalMovedBags - (smallQty + bigQty));
  const maxAllowedSmall = Math.max(0, totalMovedBags - bigQty);
  const maxAllowedBig = Math.max(0, totalMovedBags - smallQty);

  const handleBagTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onChange(buildBagTypeChangePatch(e.target.value, totalMovedBags, value, isHybrid, defaultHybridRates));
  };

  const handleSplitChange = (side: 'small' | 'big') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const patch = buildBagSplitPatch(side, e.target.value, totalMovedBags, value);
    if (patch) onChange(patch);
  };

  const handlePriceInput = (field: 'seasonalBagPrice' | 'monthlyBagPrice' | 'bagPrice') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const patch = buildHybridPricePatch(field, e.target.value);
    if (patch) onChange(patch);
  };

  const isDisabled = submitting || disabled;
  const isBagTypeLocked = isDisabled || Boolean(isConfirmed);
  const isMultiRate = isHybrid && visibility.showSeasonalRate && visibility.showMonthlyRate;

  return (
    <div className={isMultiRate ? styles.rowLayout5 : styles.rowLayout4}>
      <Select
        id={isHybrid ? `${idPrefix}-bag-type-hybrid-select` : `${idPrefix}-bag-type-sb-select`}
        label="Bag Type"
        value={isHybrid ? 'Hybrid' : 'S/B'}
        onChange={handleBagTypeChange}
        disabled={isBagTypeLocked}
      >
        <option value="S/B">S/B (Small &amp; Big)</option>
        <option value="Hybrid">Hybrid</option>
      </Select>

      {isHybrid ? (
        <MergeHybridBagInputs
          idPrefix={idPrefix}
          totalMovedBags={totalMovedBags}
          value={value}
          isDisabled={isDisabled}
          showSeasonalRate={visibility.showSeasonalRate}
          showMonthlyRate={visibility.showMonthlyRate}
          onPriceInput={handlePriceInput}
        />
      ) : (
        <>
          <Input
            id={`${idPrefix}-small-bags`}
            label="Small Bags"
            rightAction={<span className={styles.rateText}>₹{smallRate}/bag</span>}
            type="number" min={0} max={maxAllowedSmall} placeholder="0"
            value={value.smallBags !== '' && value.smallBags !== undefined ? value.smallBags : ''}
            onChange={handleSplitChange('small')}
            disabled={isBagTypeLocked} readOnly={Boolean(isConfirmed)} required
          />
          <Input
            id={`${idPrefix}-big-bags`}
            label="Big Bags"
            rightAction={<span className={styles.rateText}>₹{bigRate}/bag</span>}
            type="number" min={0} max={maxAllowedBig} placeholder="0"
            value={value.bigBags !== '' && value.bigBags !== undefined ? value.bigBags : ''}
            onChange={handleSplitChange('big')}
            disabled={isBagTypeLocked} readOnly={Boolean(isConfirmed)} required
          />
        </>
      )}

      <div className={styles.fieldCol}>
        <div className={styles.labelRow}>
          <span className={styles.labelTitle}>Bal. Bags</span>
        </div>
        <div className={styles.balanceDisplay} id={isHybrid ? `${idPrefix}-balance-hybrid-display` : `${idPrefix}-balance-sb-display`}>
          <span className={styles.balanceText}>
            {isHybrid ? 0 : remainingStock} / {totalMovedBags}
          </span>
        </div>
      </div>
    </div>
  );
}
