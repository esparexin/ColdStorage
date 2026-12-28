'use client';

import React from 'react';
import { Layers } from 'lucide-react';
import { MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE, MIN_HISTORICAL_DATE_YMD, toKolkataDateParts, type OperationalBagType, type RentType } from '@cold-storage/contracts';
import { Input } from '@/components/ui';
import { RepackingHamaliSection } from './RepackingHamaliSection';
import styles from './InternalMovementModal.module.css';
import lotStyles from './MergeLotCard.module.css';

export interface MergeStep4RepackSectionProps {
  destinationChamber: string; onDestinationChamberChange: (val: string) => void;
  partyMark: string; onPartyMarkChange: (val: string) => void;
  storageMark: string;
  repackMode: boolean; onRepackModeChange?: (active: boolean) => void;
  repackBagType: OperationalBagType; onRepackBagTypeChange: (type: OperationalBagType) => void;
  repackSmall: number | ''; onRepackSmallChange: (val: number | '') => void;
  repackBig: number | ''; onRepackBigChange: (val: number | '') => void;
  repackQuantity: number | ''; onRepackQuantityChange: (val: number | '') => void;
  repackSeasonalBagPrice: number | ''; onRepackSeasonalBagPriceChange: (val: number | '') => void;
  repackMonthlyBagPrice: number | ''; onRepackMonthlyBagPriceChange: (val: number | '') => void;
  totalSourceBags: number; referenceWeight: number | ''; onReferenceWeightChange: (val: number | '') => void;
  repackHamaliCharge: number; actualRepackedBags: number; commodityHamaliRate: number;
  movementDate: string; onMovementDateChange?: (val: string) => void; targetSmallRate: number; targetBigRate: number; submitting: boolean;
  targetGrnRentType: RentType;
  totalConsolidatedBags?: number;
  targetGrnNumber?: string;
  hasMixedBagFamilies?: boolean;
}

export function MergeStep4RepackSection(props: MergeStep4RepackSectionProps) {
  const {
    destinationChamber, onDestinationChamberChange, partyMark, onPartyMarkChange, storageMark,
    repackMode, onRepackModeChange, repackBagType, onRepackBagTypeChange,
    repackSmall, onRepackSmallChange, repackBig, onRepackBigChange,
    repackQuantity, onRepackQuantityChange, repackSeasonalBagPrice, onRepackSeasonalBagPriceChange,
    repackMonthlyBagPrice, onRepackMonthlyBagPriceChange,
    referenceWeight, onReferenceWeightChange,
    commodityHamaliRate, movementDate, onMovementDateChange, targetSmallRate,
    targetBigRate, submitting, targetGrnRentType, totalConsolidatedBags, targetGrnNumber, hasMixedBagFamilies,
  } = props;

  return (
    <div className={styles.compactCard}>
      <div className={styles.cardHeader}>
        <span className={lotStyles.inlineIconRow}>
          <Layers size={14} aria-hidden="true" />
          <span>Physical Repacking — Re-Bagging</span>
        </span>
      </div>

      <RepackingHamaliSection
        repackMode={repackMode}
        onRepackModeChange={onRepackModeChange}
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
        nonRepackBags={totalConsolidatedBags ?? props.totalSourceBags}
        commodityHamaliRate={commodityHamaliRate}
        grnNumber={targetGrnNumber || storageMark}
        submitting={submitting}
        stockLabelPrefix="New Bags On GRN"
      />

      {hasMixedBagFamilies && !repackMode && (
        <div role="alert" className={styles.noticeBox} style={{ color: 'var(--color-danger-text)', borderColor: 'var(--color-danger)' }}>
          {MERGE_BAG_FAMILY_INCOMPATIBILITY_MESSAGE}
        </div>
      )}

      <div className={lotStyles.repackRowTop}>
        <div className={lotStyles.flex1}>
          <Input id="merge-destination-chamber" label="Destination Chamber *" type="text" required maxLength={20} value={destinationChamber} placeholder="e.g. A or CH-01" onChange={(e) => onDestinationChamberChange(e.target.value)} disabled={submitting} />
        </div>
        <div className={lotStyles.flex1}>
          <Input id="merge-party-mark" label="Party Mark" type="text" maxLength={20} value={partyMark} placeholder="e.g. KSN-99 (max 20)" onChange={(e) => onPartyMarkChange(e.target.value)} disabled={submitting} />
        </div>
        <div className={lotStyles.flex1}>
          <Input id="merge-storage-mark" label="Storage Mark" type="text" maxLength={20} value={storageMark} readOnly disabled={submitting} aria-label="Storage Mark (Target GRN, read-only)" title="Target GRN storage mark (read-only)" />
        </div>
      </div>

      <div className={lotStyles.repackRowTop}>
        <div className={lotStyles.flex1}>
          <Input id="merge-ref-weight" label="Reference Weight (kg) — Optional" type="number" min={0} placeholder="e.g. 2500" value={referenceWeight} onChange={(e) => onReferenceWeightChange(e.target.value !== '' ? parseFloat(e.target.value) : '')} disabled={submitting} />
        </div>
        <div className={lotStyles.flex1}>
          <Input id="merge-date" label="Merge Date *" type="date" min={MIN_HISTORICAL_DATE_YMD} max={toKolkataDateParts(new Date())?.ymd} value={movementDate} onChange={(e) => onMovementDateChange?.(e.target.value)} disabled={submitting} title="Authoritative operational date" required />
        </div>
      </div>
    </div>
  );
}
