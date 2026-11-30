'use client';

import React, { useState } from 'react';
import {
  formatConfirmedBagComposition,
  toOperationalBagType,
  type Commodity,
  type Grn,
  type OperationalBagType,
  type RepackGrnInput,
} from '@cold-storage/contracts';
import { Button, Input } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { validateRepackOperation } from './grnSorting.helper';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep2RepackProps {
  grn: Grn;
  commodity?: Commodity | null;
  submitting: boolean;
  onExecuteRepack: (input: RepackGrnInput) => Promise<void>;
  onBack: () => void;
}

export function GrnSortingStep2Repack({
  grn,
  commodity,
  submitting,
  onExecuteRepack,
  onBack,
}: GrnSortingStep2RepackProps) {
  const originalBags = grn.closingBags ?? grn.bags;
  const resultingBagType: OperationalBagType = toOperationalBagType(grn.bagType);
  const isHybrid = resultingBagType === 'Hybrid';
  const repackedSmallBags = isHybrid ? undefined : (grn.smallBags ?? originalBags);
  const repackedBigBags = isHybrid ? undefined : (grn.bigBags ?? 0);
  const repackedQuantity = isHybrid ? originalBags : undefined;
  const totalRepacked = originalBags;

  const [destinationChamber, setDestinationChamber] = useState<string>(grn.chamber || '');
  const [partyMark, setPartyMark] = useState<string>(grn.partyMark || '');
  const [referenceWeight, setReferenceWeight] = useState<string>(grn.totalBagsWeight != null ? String(grn.totalBagsWeight) : '');
  const [remarks, setRemarks] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const isConfirmed = grn.isCompositionVerified === true;
  const [isCustomerAgreed, setIsCustomerAgreed] = useState<boolean>(true);

  const defaultLaborRate = (commodity?.isHamaliApplicable || (commodity?.hamaliRate ?? 0) > 0)
    ? (commodity?.hamaliRate ?? 0) : 0;
  const [laborRate, setLaborRate] = useState<string>(defaultLaborRate > 0 ? String(defaultLaborRate) : '');

  const parsedLaborRate = isCustomerAgreed ? (Number(laborRate) || 0) : 0;
  const sortingLaborCharge = isCustomerAgreed && parsedLaborRate > 0 ? totalRepacked * parsedLaborRate : 0;
  const totalServiceCharge = sortingLaborCharge;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const error = validateRepackOperation(
      {
        resultingBagType,
        destinationChamber: destinationChamber.trim(),
        repackedSmallBags: isHybrid ? null : (repackedSmallBags ?? null),
        repackedBigBags: isHybrid ? null : (repackedBigBags ?? null),
        repackedQuantity: isHybrid ? (repackedQuantity ?? null) : null,
        remarks: remarks.trim(),
      },
      originalBags,
      {
        bagType: resultingBagType,
        smallBags: repackedSmallBags,
        bigBags: repackedBigBags,
      },
    );

    if (error) {
      setValidationError(error);
      return;
    }

    await onExecuteRepack({
      grnId: grn.id,
      isCustomerAgreed,
      resultingBagType,
      destinationChamber: destinationChamber.trim(),
      partyMark: partyMark.trim() || undefined,
      repackedSmallBags,
      repackedBigBags,
      repackedQuantity,
      referenceWeight: referenceWeight.trim() ? Number(referenceWeight) : undefined,
      remarks: remarks.trim(),
      sortingLaborRatePerBag: isCustomerAgreed && parsedLaborRate > 0 ? parsedLaborRate : 0,
      totalSortingLaborCharge: isCustomerAgreed && sortingLaborCharge > 0 ? sortingLaborCharge : 0,
      totalServiceCharge: isCustomerAgreed && totalServiceCharge > 0 ? totalServiceCharge : 0,
    });
  };

  return (
    <form onSubmit={handleSubmit} className={styles.formCard}>
      {validationError && <Banner message={validationError} id="repack-validation-banner" />}

      <div className={styles.formCardTitle}>Step 2: Repacking &amp; Service Invoicing</div>
      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', margin: 0 }}>
        Confirmed bag composition is preserved 1:1. Specify destination chamber, marks, and sorting labor rate.
      </p>

      {isConfirmed && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', margin: 'var(--space-2) 0' }}>
          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: 'var(--color-text-secondary)' }}>
            Hamali Charge Generation *
          </span>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <Button
              type="button"
              size="sm"
              variant={isCustomerAgreed ? 'primary' : 'outline'}
              onClick={() => setIsCustomerAgreed(true)}
              disabled={submitting}
            >
              Generate Hamali Charge
            </Button>
            <Button
              type="button"
              size="sm"
              variant={!isCustomerAgreed ? 'primary' : 'outline'}
              onClick={() => setIsCustomerAgreed(false)}
              disabled={submitting}
            >
              Do Not Generate Now
            </Button>
          </div>
          {isCustomerAgreed && (
            <Banner message="Hamali charge will be generated now. Once billed, it will not be charged again during Outward Delivery, Merge, Sorting, or Ownership Transfer." id="generate-hamali-banner" />
          )}
        </div>
      )}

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
          <Input id="repack-destination-chamber" label="Destination Chamber *" type="text" required maxLength={20} value={destinationChamber} onChange={(e) => setDestinationChamber(e.target.value)} placeholder={grn.chamber ? `Current: ${grn.chamber}` : 'e.g. A or CH-01'} disabled={submitting} />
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
            onChange={(e) => setPartyMark(e.target.value)}
            placeholder="e.g. KSN-99 (max 20)"
            disabled={submitting}
          />
        </div>

        <div className={styles.fieldGroup}>
          <Input id="repack-reference-weight" label="Resulting Weight (kg, optional)" type="number" min={0.1} step={0.1} value={referenceWeight} onChange={(e) => setReferenceWeight(e.target.value)} placeholder="e.g. 4950" />
        </div>

        <div className={styles.fieldGroup}>
          <Input id="repack-labor-rate" label="Sorting Labor Rate (₹/bag)" type="number" min={0} step={0.5} value={isCustomerAgreed ? laborRate : '0'} onChange={(e) => setLaborRate(e.target.value)} placeholder="e.g. 5" disabled={!isCustomerAgreed || submitting} />
        </div>
      </div>

      <div className={styles.fieldGroup}>
        <Input id="repack-remarks" label="Repacking Remarks *" type="text" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Sorted, graded and rebagged" required />
      </div>

      <div className={styles.lotSummaryCard}>
        <div className={styles.summaryGrid}>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Original Stock</span>
            <span className={styles.summaryValue}>{originalBags} bags</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Repacked Stock</span>
            <span className={styles.summaryValue}>{totalRepacked} bags</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Labor / Hamali Charge</span>
            <span className={styles.summaryValue}>{isCustomerAgreed ? `₹${sortingLaborCharge.toFixed(2)}${parsedLaborRate > 0 ? ` (@ ₹${parsedLaborRate}/bag)` : ''}` : 'Deferred to Next Movement (₹0.00)'}</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Total Service Charges</span>
            <span className={styles.summaryValue} style={{ color: 'var(--color-primary-text)', fontWeight: 'bold' }}>₹{totalServiceCharge.toFixed(2)}</span>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'var(--space-2)' }}>
        <Button variant="outline" size="sm" onClick={onBack} disabled={submitting}>← Back to Sorting Step</Button>
        <Button id="execute-repack-btn" type="submit" variant="primary" size="sm" isLoading={submitting} disabled={submitting}>{isCustomerAgreed ? 'Execute & Generate Hamali Bill' : 'Confirm Without Hamali Charge'}</Button>
      </div>
    </form>
  );
}
