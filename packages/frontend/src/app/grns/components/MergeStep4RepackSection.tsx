'use client';

import React from 'react';
import { Layers } from 'lucide-react';
import type { OperationalBagType, RentType } from '@cold-storage/contracts';
import { Button, Input } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { MergeRepackBagInputs } from './MergeRepackBagInputs';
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
}

export function MergeStep4RepackSection(props: MergeStep4RepackSectionProps) {
  const {
    destinationChamber, onDestinationChamberChange, partyMark, onPartyMarkChange, storageMark,
    repackMode, onRepackModeChange, repackBagType, onRepackBagTypeChange,
    repackSmall, onRepackSmallChange, repackBig, onRepackBigChange,
    repackQuantity, onRepackQuantityChange, repackSeasonalBagPrice, onRepackSeasonalBagPriceChange,
    repackMonthlyBagPrice, onRepackMonthlyBagPriceChange,
    referenceWeight, onReferenceWeightChange, repackHamaliCharge,
    actualRepackedBags, commodityHamaliRate, movementDate, onMovementDateChange, targetSmallRate,
    targetBigRate, submitting, targetGrnRentType, totalConsolidatedBags, targetGrnNumber,
  } = props;

  return (
    <div className={styles.compactCard}>
      <div className={styles.cardHeader}>
        <span className={lotStyles.inlineIconRow}>
          <Layers size={14} aria-hidden="true" />
          <span>Physical Repacking — Re-Bagging</span>
        </span>
      </div>

      <div className={lotStyles.repackSectionCol}>
        <span className={lotStyles.sectionLabelXs}>Repacking Hamali Generation *</span>
        <div className={lotStyles.flexRowGap2}>
          <Button type="button" size="sm" variant={repackMode ? 'primary' : 'outline'} onClick={() => onRepackModeChange?.(true)} disabled={submitting}>
            Generate Hamali Charge
          </Button>
          <Button type="button" size="sm" variant={!repackMode ? 'primary' : 'outline'} onClick={() => onRepackModeChange?.(false)} disabled={submitting}>
            Do Not Generate Now
          </Button>
        </div>
        {repackMode && (
          <Banner
            message="Repacking Hamali charge will be generated now on confirmed repacked bags. Once billed, it will not be charged again during Outward Delivery, Merge, Sorting, or Ownership Transfer."
            id="generate-merge-hamali-banner"
          />
        )}
      </div>

      <div className={lotStyles.repackFieldsCol}>
        {repackMode && (
          <MergeRepackBagInputs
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
            <span>New Bags On GRN #{targetGrnNumber || storageMark}:</span>
            <strong style={{ color: 'var(--color-primary-text)' }}>
              {repackMode
                ? `${actualRepackedBags} Bags${repackBagType === 'S/B' && typeof repackSmall === 'number' && typeof repackBig === 'number' ? ` (${repackSmall} Small, ${repackBig} Big)` : ''}, ${repackBagType}`
                : `${totalConsolidatedBags ?? props.totalSourceBags} Bags`}
            </strong>
          </div>

          <div className={`${lotStyles.summaryStatBox} ${lotStyles.summaryStatMuted}`}>
            <span>Repacking Hamali charges:</span>
            {repackMode && repackHamaliCharge > 0 ? (
              <span>
                <strong style={{ color: 'var(--color-text-primary)' }}>₹{repackHamaliCharge}</strong> ({actualRepackedBags} bags @ ₹{commodityHamaliRate}/bag)
              </span>
            ) : (
              <span style={{ color: 'var(--color-text-muted)' }}>
                {repackMode ? '₹0 (Exempt / ₹0 Commodity Rate)' : '₹0 (Not Generated Now)'}
              </span>
            )}
          </div>
        </div>
      </div>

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
          <Input id="merge-date" label="Merge Date *" type="date" value={movementDate} onChange={(e) => onMovementDateChange?.(e.target.value)} disabled={submitting} title="Authoritative operational date" required />
        </div>
      </div>
    </div>
  );
}
