'use client';

import React from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Grn, OutwardBagCategory } from '@cold-storage/contracts';
import { TransferOwnershipConfirmation } from './TransferOwnershipConfirmation';
import { WizardStepActions } from './WizardStepActions';
import styles from './InternalMovementModal.module.css';

interface TransferStep2DuesProps {
  currentGrn: Grn;
  remainingBags: number;
  isUnverified: boolean;
  confirmedSmallBags: number | '';
  onSmallChange: (val: number | '') => void;
  confirmedBigBags: number | '';
  onBigChange: (val: number | '') => void;
  sourceBagCategory: OutwardBagCategory;
  onCategoryChange: (cat: OutwardBagCategory) => void;
  sourceBagPrice: number | '';
  onPriceChange: (p: number | '') => void;
  sourceSeasonalBagPrice: number | '';
  onSeasonalPriceChange: (p: number | '') => void;
  sourceMonthlyBagPrice: number | '';
  onMonthlyPriceChange: (p: number | '') => void;
  movementDate: string;
  submitting: boolean;
  onBack: () => void;
  onNext: () => void;
}

export function TransferStep2Dues(props: TransferStep2DuesProps) {
  const {
    currentGrn, remainingBags, isUnverified, confirmedSmallBags, onSmallChange,
    confirmedBigBags, onBigChange, sourceBagCategory, onCategoryChange,
    sourceBagPrice, onPriceChange, sourceSeasonalBagPrice, onSeasonalPriceChange,
    sourceMonthlyBagPrice, onMonthlyPriceChange, movementDate,
    submitting, onBack, onNext,
  } = props;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      {/* Bag Details Card */}
      <div className={styles.compactCard}>
        <div className={styles.cardHeader}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1-5)' }}>
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Bag Details</span>
          </span>
        </div>

        <TransferOwnershipConfirmation
          remainingBags={remainingBags}
          isUnverified={isUnverified}
          confirmedSmallBags={confirmedSmallBags}
          confirmedBigBags={confirmedBigBags}
          onSmallChange={onSmallChange}
          onBigChange={onBigChange}
          sourceBagCategory={sourceBagCategory}
          onCategoryChange={onCategoryChange}
          sourceBagPrice={sourceBagPrice}
          onPriceChange={onPriceChange}
          sourceSeasonalBagPrice={sourceSeasonalBagPrice}
          onSeasonalPriceChange={onSeasonalPriceChange}
          sourceMonthlyBagPrice={sourceMonthlyBagPrice}
          onMonthlyPriceChange={onMonthlyPriceChange}
          rentType={currentGrn.rentType}
          inwardDate={currentGrn.date}
          movementDate={movementDate}
          chamber={currentGrn.chamber}
          disabled={submitting}
        />
      </div>

      <WizardStepActions
        onBack={onBack}
        backLabel="Back to Transferee"
        onNext={onNext}
        nextLabel="Next: Rent & Dues"
        submitting={submitting}
      />
    </div>
  );
}
