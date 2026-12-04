'use client';

import React from 'react';
import {
  calculateRepackHamaliSummary,
  formatRepackStockLabel,
  REPACK_DECISION_COPY,
  type OperationalBagType,
  type RentType,
} from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { MergeRepackBagInputs } from './MergeRepackBagInputs';
import lotStyles from './MergeLotCard.module.css';

export interface RepackingHamaliSectionProps {
  idPrefix?: string;
  repackMode: boolean;
  onRepackModeChange?: (active: boolean) => void;
  repackBagType: OperationalBagType;
  onRepackBagTypeChange: (type: OperationalBagType) => void;
  repackSmall: number | '';
  onRepackSmallChange: (val: number | '') => void;
  repackBig: number | '';
  onRepackBigChange: (val: number | '') => void;
  repackQuantity: number | '';
  onRepackQuantityChange: (val: number | '') => void;
  repackSeasonalBagPrice: number | '';
  onRepackSeasonalBagPriceChange: (val: number | '') => void;
  repackMonthlyBagPrice: number | '';
  onRepackMonthlyBagPriceChange: (val: number | '') => void;
  targetSmallRate: number;
  targetBigRate: number;
  targetGrnRentType: RentType;
  nonRepackBags: number;
  commodityHamaliRate: number;
  grnNumber?: string;
  submitting: boolean;
  bannerId?: string;
  showBanner?: boolean;
  alwaysShowBagInputs?: boolean;
  stockLabelPrefix?: string;
  hamaliLabel?: string;
}

/**
 * Single centralized Repacking & New Bags Hamali UI control shared across
 * Merge, Ownership Transfer, and Standalone Sorting & Repacking.
 */
export function RepackingHamaliSection(props: RepackingHamaliSectionProps) {
  const {
    idPrefix = 'repack',
    repackMode, onRepackModeChange, repackBagType, onRepackBagTypeChange,
    repackSmall, onRepackSmallChange, repackBig, onRepackBigChange,
    repackQuantity, onRepackQuantityChange, repackSeasonalBagPrice, onRepackSeasonalBagPriceChange,
    repackMonthlyBagPrice, onRepackMonthlyBagPriceChange, targetSmallRate, targetBigRate,
    targetGrnRentType, nonRepackBags, commodityHamaliRate, grnNumber, submitting,
    bannerId = `${idPrefix}-hamali-banner`, showBanner = true, alwaysShowBagInputs = false,
    stockLabelPrefix = 'New Bags On GRN', hamaliLabel = 'Repacking Hamali charges:',
  } = props;

  const summary = calculateRepackHamaliSummary({
    isRepackSelected: repackMode,
    bagType: repackBagType,
    smallBags: repackSmall,
    bigBags: repackBig,
    quantity: repackQuantity,
    hamaliRate: commodityHamaliRate,
  });

  const stockLabel = formatRepackStockLabel({
    isRepackSelected: repackMode || alwaysShowBagInputs,
    bagType: repackBagType,
    smallBags: repackSmall,
    bigBags: repackBig,
    quantity: repackQuantity,
    nonRepackBags,
  });

  return (
    <>
      <div className={lotStyles.repackSectionCol}>
        <span className={lotStyles.sectionLabelXs}>{REPACK_DECISION_COPY.sectionLabel}</span>
        <div className={lotStyles.flexRowGap2}>
          <Button type="button" size="sm" variant={repackMode ? 'primary' : 'outline'} onClick={() => onRepackModeChange?.(true)} disabled={submitting}>
            {REPACK_DECISION_COPY.generateLabel}
          </Button>
          <Button type="button" size="sm" variant={!repackMode ? 'primary' : 'outline'} onClick={() => onRepackModeChange?.(false)} disabled={submitting}>
            {REPACK_DECISION_COPY.deferLabel}
          </Button>
        </div>
        {showBanner && repackMode && (
          <Banner message={REPACK_DECISION_COPY.generateBanner} id={bannerId} />
        )}
      </div>

      <div className={lotStyles.repackFieldsCol}>
        {(repackMode || alwaysShowBagInputs) && (
          <MergeRepackBagInputs
            idPrefix={idPrefix}
            repackBagType={repackBagType}
            onRepackBagTypeChange={onRepackBagTypeChange}
            repackSmall={repackSmall}
            onRepackSmallChange={onRepackSmallChange}
            repackBig={repackBig}
            onRepackBigChange={onRepackBigChange}
            repackQuantity={repackQuantity}
            onRepackQuantityChange={onRepackQuantityChange}
            repackSeasonalBagPrice={repackSeasonalBagPrice}
            onRepackSeasonalBagPriceChange={onRepackSeasonalBagPriceChange}
            repackMonthlyBagPrice={repackMonthlyBagPrice}
            onRepackMonthlyBagPriceChange={onRepackMonthlyBagPriceChange}
            targetSmallRate={targetSmallRate}
            targetBigRate={targetBigRate}
            targetGrnRentType={targetGrnRentType}
            submitting={submitting}
          />
        )}

        <div className={lotStyles.flexRowGap2}>
          <div className={lotStyles.summaryStatBox}>
            <span>{stockLabelPrefix}{grnNumber ? ` #${grnNumber}` : ''}:</span>
            <strong style={{ color: 'var(--color-primary-text)' }}>{stockLabel}</strong>
          </div>

          <div className={`${lotStyles.summaryStatBox} ${lotStyles.summaryStatMuted}`}>
            <span>{hamaliLabel}</span>
            {summary.isRepackSelected && summary.hamaliCharge > 0 ? (
              <span>
                <strong style={{ color: 'var(--color-text-primary)' }}>₹{summary.hamaliCharge}</strong> ({summary.totalBags} bags @ ₹{summary.hamaliRate}/bag)
              </span>
            ) : (
              <span style={{ color: 'var(--color-text-muted)' }}>
                {summary.isRepackSelected ? '₹0 (Exempt / ₹0 Commodity Rate)' : '₹0 (Not Generated Now)'}
              </span>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
