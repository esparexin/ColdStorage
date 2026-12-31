'use client';

import React from 'react';
import {
  formatConfirmedBagComposition, resolveEffectiveGrnRentType, resolveRepackedLockedPeriodKeys, toExcludedPeriodKeys,
  type Commodity,
  type Grn,
  type RepackConfirmation,
} from '@cold-storage/contracts';
import { Badge, Button, Input } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { HybridYearlyRateAdjustments } from '@/components/rent/HybridYearlyRateAdjustments';
import { useGrnSortingStep1Form } from '../hooks/useGrnSortingStep1Form';
import { GrnSortingStep1BagFields } from './GrnSortingStep1BagFields';
import { GrnSortingStep1Breakdown } from './GrnSortingStep1Breakdown';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep1ConfirmProps {
  facilityId: string;
  grn: Grn;
  commodity?: Commodity | null;
  submitting: boolean;
  onContinue: (input: RepackConfirmation) => Promise<void>;
}

export function GrnSortingStep1Confirm({
  facilityId, grn, commodity, submitting, onContinue,
}: GrnSortingStep1ConfirmProps) {
  const form = useGrnSortingStep1Form(grn, onContinue, commodity, facilityId);

  return (
    <div className={styles.modalContainer}>
      {(form.validationError || form.liveMismatchNotice) && (
        <Banner message={form.validationError || form.liveMismatchNotice!} id="sorting-validation-banner" />
      )}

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

          <GrnSortingStep1BagFields
            availableBags={form.availableBags} isAlreadyVerified={form.isAlreadyVerified} isHybrid={form.isHybrid}
            confirmedBagType={form.confirmedBagType} onBagTypeChange={form.setConfirmedBagType}
            confirmedSmallBags={form.confirmedSmallBags} confirmedBigBags={form.confirmedBigBags} onBagChange={form.handleBagChange}
            seasonalBagPrice={form.seasonalBagPrice} onSeasonalBagPriceChange={form.setSeasonalBagPrice}
            monthlyBagPrice={form.monthlyBagPrice} onMonthlyBagPriceChange={form.setMonthlyBagPrice}
            showSeasonalRate={form.showSeasonalRate} showMonthlyRate={form.showMonthlyRate}
            totalWeight={form.totalWeight} onTotalWeightChange={form.setTotalWeight}
          />
          {form.isHybrid && (
            <HybridYearlyRateAdjustments
              rentType={resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date })}
              inwardDate={grn.date} operationalDate={new Date()} completedRentThrough={grn.completedRentThrough}
              excludePeriodKeys={toExcludedPeriodKeys(form.rentSummary?.extensions ?? [])} completedOnly
              lockedPeriodKeys={resolveRepackedLockedPeriodKeys(grn)}
              baseSeasonalRate={form.parsedSeasonalPrice ?? grn.smallBagPrice ?? grn.bagPrice}
              baseMonthlyRate={form.parsedMonthlyPrice ?? grn.bigBagPrice ?? grn.bagPrice}
              value={form.yearlyHybridRates} onChange={form.setYearlyHybridRates} readOnly={submitting}
            />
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
              yearlyHybridRates={form.isHybrid ? form.yearlyHybridRates : undefined}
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
              Continue to Repacking
            </Button>
          </div>
        </form>
    </div>
  );
}
