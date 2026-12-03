'use client';

import React from 'react';
import {
  formatConfirmedBagComposition,
  type Commodity,
  type Grn,
  type SortGrnInput,
  type SortGrnResult,
} from '@cold-storage/contracts';
import { Badge, Button, Input } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useGrnSortingStep1Form } from '../hooks/useGrnSortingStep1Form';
import { GrnSortingStep1BagFields } from './GrnSortingStep1BagFields';
import { GrnSortingStep1Breakdown } from './GrnSortingStep1Breakdown';
import { GrnSortingStep1Success } from './GrnSortingStep1Success';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep1ConfirmProps {
  grn: Grn;
  commodity?: Commodity | null;
  submitting: boolean;
  onConfirmAndBill: (input: SortGrnInput) => Promise<void>;
  sortingResult: SortGrnResult | null;
  onProceedToRepack: () => void;
}

export function GrnSortingStep1Confirm({
  grn,
  commodity,
  submitting,
  onConfirmAndBill,
  sortingResult,
  onProceedToRepack,
}: GrnSortingStep1ConfirmProps) {
  const form = useGrnSortingStep1Form(grn, onConfirmAndBill);

  return (
    <div className={styles.modalContainer}>
      {(form.validationError || form.liveMismatchNotice) && (
        <Banner message={form.validationError || form.liveMismatchNotice!} id="sorting-validation-banner" />
      )}

      {sortingResult?.isSortingComplete ? (
        <GrnSortingStep1Success
          sortingResult={sortingResult}
          onProceedToRepack={onProceedToRepack}
        />
      ) : (
        <form onSubmit={form.handleSubmit} className={styles.formCard}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <div className={styles.formCardTitle}>Step 1: Confirm Existing Lot &amp; Generate Rent Bill</div>
            {form.isAlreadyVerified && (
              <Badge variant="success">
                Confirmed: {formatConfirmedBagComposition({
                  isHybrid: form.isHybrid,
                  remainingBags: form.availableBags,
                  smallBags: Number(form.confirmedSmallBags),
                  bigBags: Number(form.confirmedBigBags),
                })}
              </Badge>
            )}
          </div>
          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', margin: 0 }}>
            {form.isAlreadyVerified
              ? 'Bag details are confirmed from previous activity history. Review the rent obligation and bill before repacking.'
              : 'Verify the existing lot details below. Rent obligation will be recalculated and billed before repacking is enabled.'}
          </p>

          <GrnSortingStep1BagFields
            availableBags={form.availableBags}
            isAlreadyVerified={form.isAlreadyVerified}
            isHybrid={form.isHybrid}
            confirmedBagType={form.confirmedBagType}
            onBagTypeChange={form.setConfirmedBagType}
            confirmedSmallBags={form.confirmedSmallBags}
            confirmedBigBags={form.confirmedBigBags}
            onBagChange={form.handleBagChange}
            totalWeight={form.totalWeight}
            onTotalWeightChange={form.setTotalWeight}
          />

          <div className={styles.fieldGroup}>
            <Input
              id="sorting-payment-notes"
              label="Sorting Notes (optional)"
              type="text"
              maxLength={250}
              value={form.paymentNotes}
              onChange={(e) => form.setPaymentNotes(e.target.value)}
              placeholder="e.g. Verified by operator prior to rebagging"
            />
          </div>

          {form.isFormValid && (
            <GrnSortingStep1Breakdown
              grn={grn}
              commodity={commodity}
              confirmedBagType={form.confirmedBagType}
              smallBags={form.isHybrid ? form.availableBags : (form.parsedSmall ?? 0)}
              bigBags={form.isHybrid ? 0 : (form.parsedBig ?? 0)}
            />
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-1)' }}>
            <Button
              id="confirm-sort-btn"
              type="submit"
              variant="primary"
              size="sm"
              isLoading={submitting}
              disabled={submitting || !form.isFormValid}
            >
              Confirm Details &amp; Generate Bill
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
