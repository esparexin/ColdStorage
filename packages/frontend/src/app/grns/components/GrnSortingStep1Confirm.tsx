'use client';

import React from 'react';
import {
  formatConfirmedBagComposition,
  type Commodity,
  type Grn,
  type PaymentMode,
  type SortGrnInput,
  type SortGrnResult,
} from '@cold-storage/contracts';
import { Badge, Button, Input, Select } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useGrnSortingStep1Form } from '../hooks/useGrnSortingStep1Form';
import { GrnSortingStep1BagFields } from './GrnSortingStep1BagFields';
import { GrnSortingStep1Breakdown } from './GrnSortingStep1Breakdown';
import { GrnSortingStep1Success } from './GrnSortingStep1Success';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep1ConfirmProps {
  facilityId: string;
  grn: Grn;
  commodity?: Commodity | null;
  submitting: boolean;
  onConfirmAndBill: (input: SortGrnInput) => Promise<void>;
  sortingResult: SortGrnResult | null;
  onFinishSorting: () => void;
  onProceedToRepack: () => void;
}

export function GrnSortingStep1Confirm({
  facilityId, grn, commodity, submitting, onConfirmAndBill,
  sortingResult, onFinishSorting, onProceedToRepack,
}: GrnSortingStep1ConfirmProps) {
  const form = useGrnSortingStep1Form(grn, onConfirmAndBill, commodity, facilityId);

  return (
    <div className={styles.modalContainer}>
      {(form.validationError || form.liveMismatchNotice) && (
        <Banner message={form.validationError || form.liveMismatchNotice!} id="sorting-validation-banner" />
      )}

      {sortingResult?.isSortingComplete ? (
        <GrnSortingStep1Success
          facilityId={facilityId} sortingResult={sortingResult}
          onFinishSorting={onFinishSorting} onProceedToRepack={onProceedToRepack}
        />
      ) : (
        <form onSubmit={form.handleSubmit} className={styles.formCard}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <div className={styles.formCardTitle}>Step 1: Confirm Existing Lot &amp; Rent Assessment</div>
            {form.isAlreadyVerified && (
              <Badge variant="success">
                Confirmed: {formatConfirmedBagComposition({
                  isHybrid: form.isHybrid, remainingBags: form.availableBags,
                  smallBags: Number(form.confirmedSmallBags), bigBags: Number(form.confirmedBigBags),
                })}
              </Badge>
            )}
          </div>
          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', margin: 0 }}>
            {form.isAlreadyVerified
              ? 'Bag details are confirmed from previous activity history. Review completed rent obligations and confirm sorting.'
              : 'Verify the existing lot composition below before completing sorting or proceeding to repacking.'}
          </p>

          <GrnSortingStep1BagFields
            availableBags={form.availableBags} isAlreadyVerified={form.isAlreadyVerified} isHybrid={form.isHybrid}
            confirmedBagType={form.confirmedBagType} onBagTypeChange={form.setConfirmedBagType}
            confirmedSmallBags={form.confirmedSmallBags} confirmedBigBags={form.confirmedBigBags} onBagChange={form.handleBagChange}
            seasonalBagPrice={form.seasonalBagPrice} onSeasonalBagPriceChange={form.setSeasonalBagPrice}
            monthlyBagPrice={form.monthlyBagPrice} onMonthlyBagPriceChange={form.setMonthlyBagPrice}
            showSeasonalRate={form.showSeasonalRate} showMonthlyRate={form.showMonthlyRate}
            totalWeight={form.totalWeight} onTotalWeightChange={form.setTotalWeight}
          />

          {form.hasHistoricalDues ? (
            <div className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <Select
                  id="sorting-payment-decision" label="Historical Rent Settlement" value={form.paymentDecision}
                  onChange={(e) => form.setPaymentDecision(e.target.value as 'SETTLE_NOW' | 'AGREED_PENDING')}
                >
                  <option value="AGREED_PENDING">Generate Rent Bill Only (Pay Later)</option>
                  <option value="SETTLE_NOW">Pay Now (Rent Bill + Cash Memo)</option>
                </Select>
              </div>
              {form.paymentDecision === 'SETTLE_NOW' && (
                <div className={styles.fieldGroup}>
                  <Select
                    id="sorting-payment-mode" label="Payment Mode" value={form.paymentMode}
                    onChange={(e) => form.setPaymentMode(e.target.value as PaymentMode)}
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                  </Select>
                </div>
              )}
            </div>
          ) : (
            <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', margin: 0 }}>
              Active subscription preserved — ₹0 settled historical bill issued upon confirmation; rent settles on Outward.
            </p>
          )}

          <div className={styles.fieldGroup}>
            <Input
              id="sorting-payment-notes" label="Sorting Notes (optional)" type="text" maxLength={250}
              value={form.paymentNotes} onChange={(e) => form.setPaymentNotes(e.target.value)}
              placeholder="e.g. Verified by operator prior to rebagging"
            />
          </div>

          {form.isFormValid && (
            <GrnSortingStep1Breakdown
              grn={grn} commodity={commodity} rentSummary={form.rentSummary} confirmedBagType={form.confirmedBagType}
              smallBags={form.isHybrid ? form.availableBags : (form.parsedSmall ?? 0)}
              bigBags={form.isHybrid ? 0 : (form.parsedBig ?? 0)}
              hybridSeasonalRate={form.parsedSeasonalPrice} hybridMonthlyRate={form.parsedMonthlyPrice}
            />
          )}

          <label htmlFor="sorting-physical-activity-confirm" style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)', cursor: 'pointer' }}>
            <input
              id="sorting-physical-activity-confirm" type="checkbox"
              checked={form.physicalActivityConfirmed}
              onChange={(e) => form.setPhysicalActivityConfirmed(e.target.checked)}
            />
            <span>Confirm physical sorting / repacking activity is occurring on this lot. If goods are only leaving storage without sorting/repacking, close this dialog and use Deliveries → Outward.</span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-1)' }}>
            <Button id="confirm-sort-btn" type="submit" variant="primary" size="sm" isLoading={submitting} disabled={submitting || !form.isFormValid || !form.physicalActivityConfirmed}>
              Confirm Details &amp; Generate Bill
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
