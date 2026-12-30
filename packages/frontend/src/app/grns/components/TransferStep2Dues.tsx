'use client';

import React, { useMemo } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  isHybridBagCategory, resolveActiveGrnRateType, resolveEffectiveGrnRentType, resolveHybridAgreement, resolveRepackedLockedPeriodKeys,
  type Commodity,
  type Grn,
  type OutwardBagCategory,
  type YearlyHybridRates,
} from '@cold-storage/contracts';
import { Input } from '@/components/ui';
import { HybridYearlyRateAdjustments } from '@/components/rent/HybridYearlyRateAdjustments';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { MergeBagTypeFields } from './MergeBagTypeFields';
import { resolveInitialHybridTransferRates, resolveTransferRates } from './transferRentRates.helper';
import { WizardStepActions } from './WizardStepActions';
import styles from './InternalMovementModal.module.css';

interface TransferStep2DuesProps {
  currentGrn: Grn;
  commodity?: Commodity;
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
  sourceSeasonalBagPrice: number | ''; onSeasonalPriceChange: (p: number | '') => void;
  sourceMonthlyBagPrice: number | ''; onMonthlyPriceChange: (p: number | '') => void;
  yearlyHybridRates?: YearlyHybridRates; onYearlyHybridRatesChange?: (next: YearlyHybridRates | undefined) => void;
  movementDate: string; submitting: boolean; onBack: () => void; onNext: () => void;
}

export function TransferStep2Dues(props: TransferStep2DuesProps) {
  const {
    currentGrn, commodity, remainingBags, isUnverified, confirmedSmallBags, onSmallChange,
    confirmedBigBags, onBigChange, sourceBagCategory, onCategoryChange,
    sourceBagPrice, onPriceChange, sourceSeasonalBagPrice, onSeasonalPriceChange,
    sourceMonthlyBagPrice, onMonthlyPriceChange, yearlyHybridRates, onYearlyHybridRatesChange,
    movementDate, submitting, onBack, onNext,
  } = props;

  const effectiveRentType = resolveEffectiveGrnRentType({
    rentType: currentGrn.rentType,
    inwardDate: currentGrn.date,
    asOfDate: movementDate,
  });
  const { seasonalRates, monthlyRates } = useMemo(
    () => resolveTransferRates(currentGrn, commodity, movementDate),
    [currentGrn, commodity, movementDate],
  );
  const rates = resolveActiveGrnRateType({ rentType: effectiveRentType, asOfDate: movementDate }) === 'Monthly' ? monthlyRates : seasonalRates;
  const defaultHybridRates = useMemo(
    () => resolveInitialHybridTransferRates(currentGrn, commodity),
    [currentGrn, commodity],
  );

  const value: BagConfirmationValue = {
    category: sourceBagCategory,
    quantity: remainingBags,
    bagPrice: sourceBagPrice,
    seasonalBagPrice: sourceSeasonalBagPrice,
    monthlyBagPrice: sourceMonthlyBagPrice,
    smallBags: confirmedSmallBags,
    bigBags: confirmedBigBags,
    confirmedSmallBags,
    confirmedBigBags,
  };

  const handlePatch = (patch: Partial<BagConfirmationValue>) => {
    if (patch.category !== undefined) onCategoryChange(patch.category);
    if (patch.smallBags !== undefined) onSmallChange(patch.smallBags);
    if (patch.bigBags !== undefined) onBigChange(patch.bigBags);
    if (patch.seasonalBagPrice !== undefined) onSeasonalPriceChange(patch.seasonalBagPrice);
    if (patch.monthlyBagPrice !== undefined) onMonthlyPriceChange(patch.monthlyBagPrice);
    if (patch.bagPrice !== undefined) onPriceChange(patch.bagPrice);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <div className={styles.compactCard}>
        <div className={styles.cardHeader}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1-5)' }}>
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Bag Details</span>
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
          <Input id="transfer-total-bags" label="Total Bags" type="number" value={remainingBags} readOnly disabled={submitting} aria-label="Total Bags (read-only)" />
          <Input id="transfer-inward-chamber" label="Chamber" type="text" value={currentGrn.chamber || '—'} readOnly disabled={submitting} aria-label="Chamber (read-only)" />
        </div>

        <MergeBagTypeFields
          idPrefix="transfer" value={value} onChange={handlePatch} totalMovedBags={remainingBags}
          rentType={effectiveRentType} inwardDate={currentGrn.date} movementDate={movementDate}
          submitting={submitting} rates={rates} sourceBagType={currentGrn.bagType}
          isConfirmed={!isUnverified} defaultHybridRates={defaultHybridRates}
        />
        {(isHybridBagCategory(sourceBagCategory) || isHybridBagCategory(currentGrn.bagType)) && onYearlyHybridRatesChange && (
          <HybridYearlyRateAdjustments
            rentType={effectiveRentType} inwardDate={currentGrn.date} operationalDate={movementDate}
            completedRentThrough={currentGrn.completedRentThrough} completedOnly
            lockedPeriodKeys={resolveRepackedLockedPeriodKeys(currentGrn)}
            baseSeasonalRate={typeof sourceSeasonalBagPrice === 'number' ? sourceSeasonalBagPrice : (resolveHybridAgreement(currentGrn).seasonalRate ?? currentGrn.bagPrice)}
            baseMonthlyRate={typeof sourceMonthlyBagPrice === 'number' ? sourceMonthlyBagPrice : (resolveHybridAgreement(currentGrn).monthlyRate ?? currentGrn.bagPrice)}
            value={yearlyHybridRates} onChange={onYearlyHybridRatesChange} readOnly={submitting}
          />
        )}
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
