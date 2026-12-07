'use client';

import React from 'react';
import type { OperationalBagType } from '@cold-storage/contracts';
import { Input, Select } from '@/components/ui';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep1BagFieldsProps {
  availableBags: number;
  isAlreadyVerified: boolean;
  isHybrid: boolean;
  confirmedBagType: OperationalBagType;
  onBagTypeChange: (v: OperationalBagType) => void;
  confirmedSmallBags: string;
  confirmedBigBags: string;
  onBagChange: (isSmall: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => void;
  seasonalBagPrice: string;
  onSeasonalBagPriceChange: (v: string) => void;
  monthlyBagPrice: string;
  onMonthlyBagPriceChange: (v: string) => void;
  showSeasonalRate?: boolean;
  showMonthlyRate?: boolean;
  totalWeight: string;
  onTotalWeightChange: (v: string) => void;
}

export function GrnSortingStep1BagFields({
  availableBags, isAlreadyVerified, isHybrid, confirmedBagType, onBagTypeChange,
  confirmedSmallBags, confirmedBigBags, onBagChange,
  seasonalBagPrice, onSeasonalBagPriceChange, monthlyBagPrice, onMonthlyBagPriceChange,
  showSeasonalRate = true, showMonthlyRate = true, totalWeight, onTotalWeightChange,
}: GrnSortingStep1BagFieldsProps) {
  return (
    <div className={styles.formGrid}>
      <div className={styles.fieldGroup}>
        {isAlreadyVerified ? (
          <Input
            id="confirmed-bag-type" label="Confirm Bag Type *" readOnly aria-label="Confirm Bag Type (read-only)"
            value={confirmedBagType === 'Hybrid' ? 'Hybrid' : 'S/B (Small / Big)'} title="Existing bag type confirmed before repacking"
          />
        ) : (
          <Select id="confirmed-bag-type-select" label="Confirm Bag Type *" value={confirmedBagType} onChange={(e) => onBagTypeChange(e.target.value as OperationalBagType)}>
            <option value="S/B">S/B (Small / Big)</option>
            <option value="Hybrid">Hybrid</option>
          </Select>
        )}
      </div>

      {isHybrid ? (
        <>
          <div className={styles.fieldGroup}>
            <Input id="confirmed-hybrid-bags" label="Hybrid Bags *" type="number" value={availableBags} readOnly aria-label="Hybrid Bags (read-only)" title="Confirmed Hybrid quantity matches total available stock" />
          </div>
          {!isAlreadyVerified && (
            <>
              {showSeasonalRate && (
                <div className={styles.fieldGroup}>
                  <Input id="confirmed-hybrid-seasonal-rate" label="Seasonal Rate (₹/bag) *" type="number" min={0.5} step="0.5" value={seasonalBagPrice} onChange={(e) => onSeasonalBagPriceChange(e.target.value)} placeholder="From commodity / historical" required />
                </div>
              )}
              {showMonthlyRate && (
                <div className={styles.fieldGroup}>
                  <Input id="confirmed-hybrid-monthly-rate" label="Monthly Rate (₹/bag) *" type="number" min={0.5} step="0.5" value={monthlyBagPrice} onChange={(e) => onMonthlyBagPriceChange(e.target.value)} placeholder="From commodity / historical" required />
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <div className={styles.fieldGroup}>
            <Input
              id="confirmed-small-bags" label="Small Bags *" type="number" min={0} max={availableBags} step={1}
              value={confirmedSmallBags} onChange={isAlreadyVerified ? undefined : onBagChange(true)}
              readOnly={isAlreadyVerified} aria-label={isAlreadyVerified ? 'Small Bags (read-only)' : undefined} required
            />
          </div>
          <div className={styles.fieldGroup}>
            <Input
              id="confirmed-big-bags" label="Big Bags *" type="number" min={0} max={availableBags} step={1}
              value={confirmedBigBags} onChange={isAlreadyVerified ? undefined : onBagChange(false)}
              readOnly={isAlreadyVerified} aria-label={isAlreadyVerified ? 'Big Bags (read-only)' : undefined} required
            />
          </div>
        </>
      )}

      <div className={styles.fieldGroup}>
        <Input id="confirmed-total-weight" label="Total Weight (kg, optional)" type="number" min={0.1} step={0.1} value={totalWeight} onChange={(e) => onTotalWeightChange(e.target.value)} placeholder="e.g. 5000" />
      </div>
    </div>
  );
}
