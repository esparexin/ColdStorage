'use client';

import React from 'react';
import { formatConfirmedBagComposition, type Grn } from '@cold-storage/contracts';
import { Input } from '@/components/ui';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep2FieldsProps {
  grn: Grn;
  originalBags: number;
  submitting: boolean;
  destinationChamber: string;
  onDestinationChamberChange: (v: string) => void;
  partyMark: string;
  onPartyMarkChange: (v: string) => void;
  referenceWeight: string;
  onReferenceWeightChange: (v: string) => void;
  isCustomerAgreed: boolean;
  laborRate: string;
  onLaborRateChange: (v: string) => void;
  remarks: string;
  onRemarksChange: (v: string) => void;
}

export function GrnSortingStep2Fields({
  grn, originalBags, submitting,
  destinationChamber, onDestinationChamberChange,
  partyMark, onPartyMarkChange,
  referenceWeight, onReferenceWeightChange,
  isCustomerAgreed, laborRate, onLaborRateChange,
  remarks, onRemarksChange,
}: GrnSortingStep2FieldsProps) {
  return (
    <>
      <div className={styles.formGrid}>
        <div className={styles.fieldGroup}>
          <Input
            id="confirmed-bag-composition"
            label="Confirmed Bag Composition (1:1 Preserved)"
            type="text"
            readOnly
            tabIndex={-1}
            value={formatConfirmedBagComposition({
              bagType: grn.bagType,
              smallBags: grn.smallBags,
              bigBags: grn.bigBags,
              remainingBags: originalBags,
            })}
            aria-label="Confirmed Bag Composition (Read-only, 1:1 preserved)"
          />
        </div>

        <div className={styles.fieldGroup}>
          <Input
            id="repack-destination-chamber"
            label="Destination Chamber *"
            type="text"
            required
            maxLength={20}
            value={destinationChamber}
            onChange={(e) => onDestinationChamberChange(e.target.value)}
            placeholder={grn.chamber ? `Current: ${grn.chamber}` : 'e.g. A or CH-01'}
            disabled={submitting}
          />
        </div>

        <div className={styles.fieldGroup}>
          <Input
            id="repack-storage-mark"
            label="Storage Mark"
            type="text"
            readOnly
            tabIndex={-1}
            value={grn.storageMark || grn.grnNumber}
            aria-label="Storage Mark (GR Number)"
          />
        </div>

        <div className={styles.fieldGroup}>
          <Input
            id="repack-party-mark"
            label="Party Mark"
            type="text"
            maxLength={20}
            value={partyMark}
            onChange={(e) => onPartyMarkChange(e.target.value)}
            placeholder="e.g. KSN-99 (max 20)"
            disabled={submitting}
          />
        </div>

        <div className={styles.fieldGroup}>
          <Input
            id="repack-reference-weight"
            label="Resulting Weight (kg, optional)"
            type="number"
            min={0.1}
            step={0.1}
            value={referenceWeight}
            onChange={(e) => onReferenceWeightChange(e.target.value)}
            placeholder="e.g. 4950"
          />
        </div>

        <div className={styles.fieldGroup}>
          <Input
            id="repack-labor-rate"
            label="Sorting Labor Rate (₹/bag)"
            type="number"
            min={0}
            step={0.5}
            value={isCustomerAgreed ? laborRate : '0'}
            onChange={(e) => onLaborRateChange(e.target.value)}
            placeholder="e.g. 5"
            disabled={!isCustomerAgreed || submitting}
          />
        </div>
      </div>

      <div className={styles.fieldGroup}>
        <Input
          id="repack-remarks"
          label="Repacking Remarks *"
          type="text"
          maxLength={500}
          value={remarks}
          onChange={(e) => onRemarksChange(e.target.value)}
          placeholder="e.g. Sorted, graded and rebagged"
          required
        />
      </div>
    </>
  );
}
