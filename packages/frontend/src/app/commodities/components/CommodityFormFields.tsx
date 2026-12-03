'use client';

import React from 'react';
import type { SeasonDuration } from '@cold-storage/contracts';
import { Input } from '@/components/ui';
import styles from '../page.module.css';

interface CommodityFormFieldsProps {
  formName: string;
  onNameChange: (value: string) => void;
  nameError: string | null;
  seasonDuration: SeasonDuration;
  onSeasonDurationChange: (value: SeasonDuration) => void;
  isHamaliApplicable: boolean;
  onHamaliApplicableChange: (checked: boolean) => void;
  hamaliRate: string;
  onHamaliRateChange: (value: string) => void;
  hamaliError: string | null;
  formIsActive: boolean;
  onIsActiveChange: (checked: boolean) => void;
  submitting: boolean;
}

export function CommodityFormFields({
  formName,
  onNameChange,
  nameError,
  seasonDuration,
  onSeasonDurationChange,
  isHamaliApplicable,
  onHamaliApplicableChange,
  hamaliRate,
  onHamaliRateChange,
  hamaliError,
  formIsActive,
  onIsActiveChange,
  submitting,
}: CommodityFormFieldsProps) {
  return (
    <div className={styles.formGrid}>
      <div className={styles.formColumn}>
        <Input
          id="commodity-name"
          label="Commodity Name"
          type="text"
          required
          maxLength={100}
          value={formName}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="e.g. Potato (Jyoti)"
          disabled={submitting}
          error={nameError}
        />

        <div className={styles.rateSection}>
          <label className={styles.rateSectionTitle}>Storage Duration (Select One) *</label>
          <p className={styles.formHint}>Select the applicable seasonal rent cycle</p>
          <div className={styles.radioGroup}>
            <label className={styles.radioCard} htmlFor="duration-seasonal-10m">
              <input
                id="duration-seasonal-10m"
                type="radio"
                name="seasonDuration"
                value="Seasonal"
                checked={seasonDuration === 'Seasonal'}
                onChange={() => onSeasonDurationChange('Seasonal')}
                disabled={submitting}
              />
              <div className={styles.radioContent}>
                <span className={styles.radioTitle}>Seasonal — 10 Months</span>
                <span className={styles.radioDesc}>Standard full seasonal cycle</span>
              </div>
            </label>
            <label className={styles.radioCard} htmlFor="duration-seasonal-3m">
              <input
                id="duration-seasonal-3m"
                type="radio"
                name="seasonDuration"
                value="Seasonal_3M"
                checked={seasonDuration === 'Seasonal_3M'}
                onChange={() => onSeasonDurationChange('Seasonal_3M')}
                disabled={submitting}
              />
              <div className={styles.radioContent}>
                <span className={styles.radioTitle}>Seasonal — 3 Months</span>
                <span className={styles.radioDesc}>Short season / seed cycle</span>
              </div>
            </label>
          </div>
        </div>
      </div>

      <div className={styles.formColumn}>
        <div className={styles.rateSection}>
          <label className={styles.rateSectionTitle}>Labor &amp; Handling</label>
          <p className={styles.formHint}>Upfront handling charge applied on Inward GRN</p>
          <div className={styles.sectionField}>
            <label htmlFor="commodity-hamali-applicable" className={styles.checkboxLabel}>
              <input
                id="commodity-hamali-applicable"
                type="checkbox"
                checked={isHamaliApplicable}
                onChange={(e) => onHamaliApplicableChange(e.target.checked)}
                disabled={submitting}
              />
              <span>Hamali Applicable</span>
            </label>
          </div>
          <div className={styles.sectionField}>
            <Input
              id="commodity-hamali-rate"
              label="Hamali Rate (₹ / bag)"
              type="number"
              min="0"
              step="0.5"
              value={hamaliRate}
              onChange={(e) => onHamaliRateChange(e.target.value)}
              placeholder="0.00"
              disabled={submitting || !isHamaliApplicable}
              error={hamaliError}
              helperText={!isHamaliApplicable ? 'Check Hamali Applicable to configure rate' : undefined}
            />
          </div>
        </div>

        <div className={styles.rateSection}>
          <label className={styles.rateSectionTitle}>Status</label>
          <p className={styles.formHint}>Commodity availability for storage intake</p>
          <div className={styles.sectionField}>
            <label htmlFor="commodity-is-active" className={styles.checkboxLabel}>
              <input
                id="commodity-is-active"
                type="checkbox"
                checked={formIsActive}
                onChange={(e) => onIsActiveChange(e.target.checked)}
                disabled={submitting}
              />
              <span>Active &amp; Acceptable for Inward</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
