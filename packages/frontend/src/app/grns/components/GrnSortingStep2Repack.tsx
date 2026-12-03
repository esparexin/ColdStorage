'use client';

import React from 'react';
import type { Commodity, Grn, RepackGrnInput } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useGrnSortingStep2Form } from '../hooks/useGrnSortingStep2Form';
import { GrnSortingStep2Fields } from './GrnSortingStep2Fields';
import { GrnSortingStep2HamaliSection } from './GrnSortingStep2HamaliSection';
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
  const form = useGrnSortingStep2Form(grn, commodity, onExecuteRepack);

  return (
    <form onSubmit={form.handleSubmit} className={styles.formCard}>
      {form.validationError && <Banner message={form.validationError} id="repack-validation-banner" />}

      <div className={styles.formCardTitle}>Step 2: Repacking &amp; Service Invoicing</div>
      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', margin: 0 }}>
        Confirmed bag composition is preserved 1:1. Specify destination chamber, marks, and sorting labor rate.
      </p>

      {form.isConfirmed && (
        <GrnSortingStep2HamaliSection
          isCustomerAgreed={form.isCustomerAgreed}
          onChangeAgreed={form.setIsCustomerAgreed}
          submitting={submitting}
        />
      )}

      <GrnSortingStep2Fields
        grn={grn}
        originalBags={form.originalBags}
        submitting={submitting}
        destinationChamber={form.destinationChamber}
        onDestinationChamberChange={form.setDestinationChamber}
        partyMark={form.partyMark}
        onPartyMarkChange={form.setPartyMark}
        referenceWeight={form.referenceWeight}
        onReferenceWeightChange={form.setReferenceWeight}
        isCustomerAgreed={form.isCustomerAgreed}
        laborRate={form.laborRate}
        onLaborRateChange={form.setLaborRate}
        remarks={form.remarks}
        onRemarksChange={form.setRemarks}
      />

      <div className={styles.lotSummaryCard}>
        <div className={styles.summaryGrid}>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Original Stock</span>
            <span className={styles.summaryValue}>{form.originalBags} bags</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Repacked Stock</span>
            <span className={styles.summaryValue}>{form.totalRepacked} bags</span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Labor / Hamali Charge</span>
            <span className={styles.summaryValue}>
              {form.isCustomerAgreed
                ? `₹${form.sortingLaborCharge.toFixed(2)}${form.parsedLaborRate > 0 ? ` (@ ₹${form.parsedLaborRate}/bag)` : ''}`
                : 'Deferred to Next Movement (₹0.00)'}
            </span>
          </div>
          <div className={styles.summaryItem}>
            <span className={styles.summaryLabel}>Total Service Charges</span>
            <span className={styles.summaryValue} style={{ color: 'var(--color-primary-text)', fontWeight: 'bold' }}>
              ₹{form.totalServiceCharge.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'var(--space-2)' }}>
        <Button variant="outline" size="sm" onClick={onBack} disabled={submitting}>← Back to Sorting Step</Button>
        <Button id="execute-repack-btn" type="submit" variant="primary" size="sm" isLoading={submitting} disabled={submitting}>
          {form.isCustomerAgreed ? 'Execute & Generate Hamali Bill' : 'Confirm Without Hamali Charge'}
        </Button>
      </div>
    </form>
  );
}
