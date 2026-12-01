'use client';

import React from 'react';
import { Input, Select } from '@/components/ui';
import { TransferBagConfirmationFields } from './TransferBagConfirmationFields';
import {
  deriveHybridRateVisibility,
  formatConfirmedBagComposition,
  isHybridBagCategory,
  type BagType,
  type OutwardBagCategory,
  type RentType,
} from '@cold-storage/contracts';
import styles from './InternalMovementModal.module.css';

interface Props {
  remainingBags: number;
  isUnverified: boolean;
  confirmedSmallBags: number | '';
  confirmedBigBags: number | '';
  onSmallChange: (v: number | '') => void;
  onBigChange: (v: number | '') => void;
  sourceBagCategory?: OutwardBagCategory | BagType;
  onCategoryChange?: (v: OutwardBagCategory) => void;
  sourceBagPrice: number | '';
  onPriceChange: (v: number | '') => void;
  sourceSeasonalBagPrice?: number | '';
  onSeasonalPriceChange?: (v: number | '') => void;
  sourceMonthlyBagPrice?: number | '';
  onMonthlyPriceChange?: (v: number | '') => void;
  rentType?: RentType;
  inwardDate?: Date | string;
  movementDate?: string;
  chamber?: string;
  disabled?: boolean;
}

/** Ownership confirmation: Total Bags (read-only), Bag Category (Auto / S/B / Hybrid rates) */
export function TransferOwnershipConfirmation(p: Props) {
  const currentBagType = p.sourceBagCategory;
  const isHybrid = currentBagType === 'Hybrid' || isHybridBagCategory(currentBagType);
  const isConfirmed = !p.isUnverified;
  const visibility = deriveHybridRateVisibility({
    rentType: p.rentType,
    inwardDate: p.inwardDate,
    deliveryDate: p.movementDate,
  });

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 'var(--space-2)' }}>
        <Input
          id="transfer-total-bags"
          label="Total Bags"
          type="number"
          value={p.remainingBags}
          readOnly
          disabled={p.disabled}
          aria-label="Total Bags (read-only)"
          title="Authoritative remaining stock"
        />

        <Input
          id="transfer-inward-chamber"
          label="Chamber"
          type="text"
          value={p.chamber || 'Chamber 2'}
          readOnly
          disabled={p.disabled}
          aria-label="Chamber (read-only)"
          title="Inward Chamber (SSOT)"
        />

        {isConfirmed ? (
          <Input
            id="transfer-confirmed-composition"
            label="Bag Type"
            type="text"
            value={formatConfirmedBagComposition({
              isHybrid,
              remainingBags: p.remainingBags,
              smallBags: p.confirmedSmallBags,
              bigBags: p.confirmedBigBags,
            })}
            readOnly
            disabled={p.disabled}
            aria-label="Bag Type (read-only)"
            title="Authoritative confirmed bag composition (SSOT)"
          />
        ) : (
          <Select
            id="transfer-bag-type-select"
            label="Bag Type"
            value={isHybrid ? 'Hybrid' : 'S/B'}
            onChange={(e) => {
              const val = e.target.value as OutwardBagCategory;
              p.onCategoryChange?.(val);
            }}
            disabled={p.disabled}
          >
            <option value="S/B">S/B</option>
            <option value="Hybrid">Hybrid</option>
          </Select>
        )}

        {isHybrid && (
          <>
            {!isConfirmed && (
              <Input
                id="transfer-hybrid-quantity-bags"
                label="Hybrid Bags"
                type="number"
                value={p.remainingBags}
                readOnly
                disabled={p.disabled}
                aria-label="Hybrid Bags (read-only)"
                title="Confirmed Hybrid quantity matches total available stock"
              />
            )}
            {visibility.showSeasonalRate && (
              <Input
                id="transfer-seasonal-rate"
                label="Seasonal Rate (₹/bag)"
                type="number"
                min={0}
                placeholder="0.00"
                value={p.sourceSeasonalBagPrice ?? ''}
                onChange={(e) => p.onSeasonalPriceChange?.(e.target.value === '' ? '' : Number(e.target.value))}
                disabled={p.disabled}
              />
            )}
            {visibility.showMonthlyRate && (
              <Input
                id="transfer-monthly-rate"
                label="Monthly Rate (₹/bag)"
                type="number"
                min={0}
                placeholder="0.00"
                value={p.sourceMonthlyBagPrice ?? ''}
                onChange={(e) => p.onMonthlyPriceChange?.(e.target.value === '' ? '' : Number(e.target.value))}
                disabled={p.disabled}
              />
            )}
            {!visibility.showSeasonalRate && !visibility.showMonthlyRate && (
              <Input
                id="transfer-bag-price"
                label="Each Bag Price (₹)"
                type="number"
                min={0}
                placeholder="0.00"
                value={p.sourceBagPrice}
                onChange={(e) => p.onPriceChange(e.target.value === '' ? '' : Number(e.target.value))}
                disabled={p.disabled}
              />
            )}
          </>
        )}

        {!isHybrid && !isConfirmed && (
          <TransferBagConfirmationFields
            remainingBags={p.remainingBags}
            confirmedSmallBags={p.confirmedSmallBags}
            confirmedBigBags={p.confirmedBigBags}
            onSmallChange={p.onSmallChange}
            onBigChange={p.onBigChange}
            disabled={p.disabled}
          />
        )}
      </div>
      <div className={styles.noticeBox} style={{ marginTop: 'var(--space-2)' }}>
        Rates are informational — rent follows source GRN rules and is recomputed at execution.
      </div>
    </div>
  );
}

