'use client';

import React from 'react';
import { Layers } from 'lucide-react';
import { MIN_HISTORICAL_DATE_YMD, toKolkataDateParts, type OperationalBagType, type RentType } from '@cold-storage/contracts';
import { Input } from '@/components/ui';
import { RepackingHamaliSection } from './RepackingHamaliSection';
import styles from './InternalMovementModal.module.css';
import lotStyles from './MergeLotCard.module.css';

export interface TransferStep4RepackSectionProps {
  grnNumber: string;
  destinationChamber: string;
  onDestinationChamberChange: (val: string) => void;
  partyMark: string;
  onPartyMarkChange: (val: string) => void;
  storageMark: string;
  repackMode: boolean;
  onRepackModeChange: (active: boolean) => void;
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
  referenceWeight: number | '';
  onReferenceWeightChange: (val: number | '') => void;
  movementDate: string;
  onMovementDateChange: (val: string) => void;
  targetSmallRate: number;
  targetBigRate: number;
  targetGrnRentType: RentType;
  remainingBags: number;
  commodityHamaliRate: number;
  submitting: boolean;
}

export function TransferStep4RepackSection(props: TransferStep4RepackSectionProps) {
  const {
    grnNumber, destinationChamber, onDestinationChamberChange,
    partyMark, onPartyMarkChange, storageMark,
    repackMode, onRepackModeChange, repackBagType, onRepackBagTypeChange,
    repackSmall, onRepackSmallChange, repackBig, onRepackBigChange,
    repackQuantity, onRepackQuantityChange,
    repackSeasonalBagPrice, onRepackSeasonalBagPriceChange,
    repackMonthlyBagPrice, onRepackMonthlyBagPriceChange,
    referenceWeight, onReferenceWeightChange, movementDate, onMovementDateChange,
    targetSmallRate, targetBigRate, targetGrnRentType,
    remainingBags, commodityHamaliRate, submitting,
  } = props;

  return (
    <div className={styles.compactCard}>
      <div className={styles.cardHeader}>
        <span className={lotStyles.inlineIconRow}>
          <Layers size={14} aria-hidden="true" />
          <span>Physical Repacking &amp; Transfer Details</span>
        </span>
      </div>

      <RepackingHamaliSection
        idPrefix="transfer-repack"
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
        nonRepackBags={remainingBags}
        commodityHamaliRate={commodityHamaliRate}
        grnNumber={grnNumber}
        submitting={submitting}
      />

      <div className={lotStyles.repackRowTop}>
        <div className={lotStyles.flex1}>
          <Input id="transfer-destination-chamber" label="Destination Chamber *" type="text" required maxLength={20} value={destinationChamber} placeholder="e.g. A or CH-01" onChange={(e) => onDestinationChamberChange(e.target.value)} disabled={submitting} />
        </div>
        <div className={lotStyles.flex1}>
          <Input id="transfer-party-mark" label="Party Mark" type="text" maxLength={20} value={partyMark} placeholder="e.g. KSN-99" onChange={(e) => onPartyMarkChange(e.target.value)} disabled={submitting} />
        </div>
        <div className={lotStyles.flex1}>
          <Input id="transfer-storage-mark" label="Storage Mark" type="text" maxLength={20} value={storageMark} readOnly disabled={submitting} aria-label="Storage Mark (read-only)" />
        </div>
      </div>

      <div className={lotStyles.repackRowTop}>
        <div className={lotStyles.flex1}>
          <Input id="transfer-ref-weight" label="Reference Weight (kg) — Optional" type="number" min={0} placeholder="e.g. 2500" value={referenceWeight} onChange={(e) => onReferenceWeightChange(e.target.value !== '' ? parseFloat(e.target.value) : '')} disabled={submitting} />
        </div>
        <div className={lotStyles.flex1}>
          <Input id="transfer-date" label="Transfer Date *" type="date" min={MIN_HISTORICAL_DATE_YMD} max={toKolkataDateParts(new Date())?.ymd} value={movementDate} onChange={(e) => onMovementDateChange(e.target.value)} disabled={submitting} required />
        </div>
      </div>
    </div>
  );
}
