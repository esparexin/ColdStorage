'use client';

import { isHybridBagCategory } from '@cold-storage/contracts';
import React from 'react';
import { SORTING_REPACK_STEP_LABELS, type Grn, type SortGrnResult } from '@cold-storage/contracts';
import { formatDisplayDate } from '@/lib/date-format';
import styles from './GrnSortingModal.module.css';

interface GrnSortingHeaderProps {
  currentGrn: Grn;
  activeStep: 1 | 2;
  sortingResult: SortGrnResult | null;
  availableBags: number;
}

export function GrnSortingHeader({
  currentGrn,
  activeStep,
  sortingResult,
  availableBags,
}: GrnSortingHeaderProps) {
  const isStep1Done = Boolean(sortingResult?.isSortingComplete);

  return (
    <>
      {!isHybridBagCategory(currentGrn.bagType) && <div className={styles.stepperHeader}>
        <div
          className={`${styles.stepItem} ${activeStep === 1 ? styles.stepItemActive : ''} ${
            isStep1Done ? styles.stepItemCompleted : ''
          }`}
        >
          <span
            className={`${styles.stepNumber} ${activeStep === 1 ? styles.stepNumberActive : ''} ${
              isStep1Done ? styles.stepNumberCompleted : ''
            }`}
          >
            1
          </span>
          <span>{SORTING_REPACK_STEP_LABELS.step1}</span>
        </div>

        <span style={{ color: 'var(--color-text-muted)' }}>→</span>

        <div className={`${styles.stepItem} ${activeStep === 2 ? styles.stepItemActive : ''}`}>
          <span className={`${styles.stepNumber} ${activeStep === 2 ? styles.stepNumberActive : ''}`}>
            2
          </span>
          <span>{SORTING_REPACK_STEP_LABELS.step2}</span>
        </div>
      </div>}

      <div className={styles.lotSummaryCard}>
        <div className={styles.summaryHeader}>Current Lot State (Read-Only)</div>
        <div className={styles.summaryGrid}>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>GRN Number</span>
            <span className={styles.summaryValue}>{currentGrn.grnNumber}</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Inward Date</span>
            <span className={styles.summaryValue}>{formatDisplayDate(currentGrn.date)}</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Customer</span>
            <span className={styles.summaryValue}>{currentGrn.customerName}</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Available Bags</span>
            <span className={styles.summaryValue}>{availableBags} bags</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Existing Bag Type</span>
            <span className={styles.summaryValue}>{currentGrn.bagType}</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Total Weight</span>
            <span className={styles.summaryValue}>
              {currentGrn.totalBagsWeight != null ? `${currentGrn.totalBagsWeight} kg` : '—'}
            </span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Chamber</span>
            <span className={styles.summaryValue}>{currentGrn.chamber}</span>
          </div>
        </div>
      </div>
    </>
  );
}
