'use client';

import React from 'react';
import { resolveActiveGrnRateType, type Commodity, type RentType } from '@cold-storage/contracts';
import { Select } from '@/components/ui';
import { parseNumericInput } from '../hooks/useCreateGrnForm';
import styles from '../page.module.css';

interface CreateGrnQuantitySectionProps {
  structuralLocked: boolean;
  createDate?: string;
  bags: number | '';
  onBagsChange: (v: number | '') => void;
  bagsError?: string;
  rentType: RentType;
  onRentTypeChange: (v: RentType) => void;
  selectedCommodity: Commodity | null;
}

export function CreateGrnQuantitySection({
  structuralLocked,
  createDate,
  bags,
  onBagsChange,
  bagsError,
  rentType,
  onRentTypeChange,
  selectedCommodity,
}: CreateGrnQuantitySectionProps) {
  const isThreeMonth = selectedCommodity?.seasonDuration === 'Seasonal_3M';
  const activePeriod = createDate
    ? resolveActiveGrnRateType({ rentType: isThreeMonth ? rentType : 'Seasonal', inwardDate: createDate, asOfDate: createDate })
    : null;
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
        {!isThreeMonth && activePeriod && (
          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Billing Period (Auto)</span>
            <span className={styles.grnGuidance}>
              {activePeriod === 'Monthly' ? 'Monthly (Jan–Feb; transitions to Seasonal on Mar 1)' : 'Seasonal (Mar–Dec)'}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
