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
}

export function CreateGrnQuantitySection({
  structuralLocked,
  bags,
  onBagsChange,
  bagsError,
  rentType,
  onRentTypeChange,
  selectedCommodity,
}: CreateGrnQuantitySectionProps) {
  return (
    <section className={styles.formSection}>
      <p className={styles.sectionHeading}>Quantity &amp; Rent Terms</p>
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
        <div className={styles.fieldGroup}>
          <Select
            id="create-rent-type" label="Rent Type" required disabled={structuralLocked}
            value={rentType} onChange={(e) => rentType !== e.target.value && onRentTypeChange(e.target.value as RentType)}
          >
            {selectedCommodity?.seasonDuration === 'Seasonal_3M' ? (
              <option value="Seasonal_3M">Seasonal (3 Months)</option>
            ) : (
              <option value="Seasonal">Seasonal (10 Months)</option>
            )}
            <option value="Monthly">Monthly</option>
          </Select>
        </div>
      </div>
    </section>
  );
}
