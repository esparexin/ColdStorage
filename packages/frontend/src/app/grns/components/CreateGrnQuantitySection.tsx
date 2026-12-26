'use client';

import React from 'react';
import type { Commodity, RentType } from '@cold-storage/contracts';
import { Select } from '@/components/ui';
import { parseNumericInput } from '../hooks/useCreateGrnForm';
import styles from '../page.module.css';

interface CreateGrnQuantitySectionProps {
  structuralLocked: boolean;
  bags: number | '';
  onBagsChange: (v: number | '') => void;
  bagsError?: string;
  rentType: RentType;
  onRentTypeChange: (v: RentType) => void;
  selectedCommodity: Commodity | null;
  hybrid?: boolean; onHybridChange?: (value: boolean) => void;
  rate?: number | ''; onRateChange?: (value: number | '') => void;
}

export function CreateGrnQuantitySection({
  structuralLocked,
  bags,
  onBagsChange,
  bagsError,
  rentType,
  onRentTypeChange,
  selectedCommodity, hybrid, onHybridChange, rate, onRateChange,
}: CreateGrnQuantitySectionProps) {
  const isThreeMonth = selectedCommodity?.seasonDuration === 'Seasonal_3M';
  return (
    <section className={styles.formSection}>
      <p className={styles.sectionHeading}>{isThreeMonth ? 'Quantity & Rent Terms' : 'Quantity'}</p>
      <div className={styles.formGrid}>
        <div className={styles.fieldGroup}>
          <label htmlFor="create-bags" className={styles.fieldLabel}>Total Bags *</label>
          <input
            id="create-bags" type="text" inputMode="numeric" required disabled={structuralLocked}
            value={bags} onChange={(e) => onBagsChange(parseNumericInput(e.target.value))}
            placeholder="e.g. 250"
            className={`${styles.fieldInput} ${bagsError ? styles.inputError : ''} ${structuralLocked ? styles.calculatedField : ''}`}
            aria-invalid={Boolean(bagsError)}
            aria-describedby={bagsError ? 'create-bags-error' : undefined}
          />
          {bagsError && <span id="create-bags-error" className={styles.fieldErrorText} role="alert">{bagsError}</span>}
        </div>
        {hybrid != null && <label htmlFor="create-hybrid-bag" className={styles.fieldLabel}>
          <input id="create-hybrid-bag" type="checkbox" checked={hybrid} onChange={e => onHybridChange?.(e.target.checked)} /> Hybrid
        </label>}
        {hybrid && <div className={styles.fieldGroup}>
          <label htmlFor="create-hybrid-rate" className={styles.fieldLabel}>Hybrid Rate (₹/bag)</label>
          <input id="create-hybrid-rate" required className={styles.fieldInput} type="number" min="0.01" step="0.01" value={rate}
            onChange={e => onRateChange?.(e.target.value ? Number(e.target.value) : '')} />
        </div>}
        {isThreeMonth && (
          <div className={styles.fieldGroup}>
            <Select
              id="create-rent-type" label="Rent Type" required disabled={structuralLocked}
              value={rentType} onChange={(e) => onRentTypeChange(e.target.value as RentType)}
            >
              <option value="Seasonal_3M">Seasonal (3 Months)</option>
              <option value="Monthly">Monthly</option>
            </Select>
          </div>
        )}
      </div>
    </section>
  );
}
