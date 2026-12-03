'use client';

import React from 'react';
import { Input, Select } from '@/components/ui';
import { TransferBagConfirmationFields } from './TransferBagConfirmationFields';
import { TransferHybridRateFields } from './TransferHybridRateFields';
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
          value={p.chamber || '—'}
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
            onChange={(e) => p.onCategoryChange?.(e.target.value as OutwardBagCategory)}
            disabled={p.disabled}
          >
            <option value="S/B">S/B</option>
            <option value="Hybrid">Hybrid</option>
          </Select>
        )}

        {isHybrid && (
          <TransferHybridRateFields
            isConfirmed={isConfirmed}
            remainingBags={p.remainingBags}
            showSeasonalRate={visibility.showSeasonalRate}
            showMonthlyRate={visibility.showMonthlyRate}
            sourceBagPrice={p.sourceBagPrice}
            onPriceChange={p.onPriceChange}
            sourceSeasonalBagPrice={p.sourceSeasonalBagPrice}
            onSeasonalPriceChange={p.onSeasonalPriceChange}
            sourceMonthlyBagPrice={p.sourceMonthlyBagPrice}
            onMonthlyPriceChange={p.onMonthlyPriceChange}
            disabled={p.disabled}
          />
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
