'use client';

import React, { useMemo } from 'react';
import { resolveEffectiveGrnRentType, type Commodity, type Grn, type RepackGrnInput } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useGrnSortingStep2Form } from '../hooks/useGrnSortingStep2Form';
import { GrnSortingStep2Fields } from './GrnSortingStep2Fields';
import { RepackingHamaliSection } from './RepackingHamaliSection';
import { resolveTransferRates } from './transferRentRates.helper';
import styles from './GrnSortingModal.module.css';

interface GrnSortingStep2RepackProps {
  grn: Grn;
  commodity?: Commodity | null;
  submitting: boolean;
  onExecuteRepack: (input: RepackGrnInput) => Promise<void>;
  onBack: () => void;
}

export function GrnSortingStep2Repack({
  grn, commodity, submitting, onExecuteRepack, onBack,
}: GrnSortingStep2RepackProps) {
  const form = useGrnSortingStep2Form(grn, commodity, onExecuteRepack);
  const resolvedRates = useMemo(() => resolveTransferRates(grn, commodity), [grn, commodity]);
  const activeRates = grn.rentType === 'Monthly' ? resolvedRates.monthlyRates : resolvedRates.seasonalRates;

  return (
    <form onSubmit={form.handleSubmit} className={styles.formCard}>
      {form.validationError && <Banner message={form.validationError} id="repack-validation-banner" />}

      <div className={styles.formCardTitle}>Step 2: Repacking &amp; Service Invoicing</div>
      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', margin: 0 }}>
        Specify repacked bag counts, target chamber, marks, and sorting Hamali charges.
      </p>

      <RepackingHamaliSection
        idPrefix="sorting-repack"
        repackMode={form.isCustomerAgreed}
        onRepackModeChange={form.setIsCustomerAgreed}
        repackBagType={form.repackBagType}
        onRepackBagTypeChange={form.setRepackBagType}
        repackSmall={form.repackSmall}
        onRepackSmallChange={form.setRepackSmall}
        repackBig={form.repackBig}
        onRepackBigChange={form.setRepackBig}
        repackQuantity={form.repackQuantity}
        onRepackQuantityChange={form.setRepackQuantity}
        repackSeasonalBagPrice={form.repackSeasonalBagPrice}
        onRepackSeasonalBagPriceChange={form.setRepackSeasonalBagPrice}
        repackMonthlyBagPrice={form.repackMonthlyBagPrice}
        onRepackMonthlyBagPriceChange={form.setRepackMonthlyBagPrice}
        targetSmallRate={activeRates.small}
        targetBigRate={activeRates.big}
        targetGrnRentType={resolveEffectiveGrnRentType({ rentType: grn.rentType, inwardDate: grn.date })}
        nonRepackBags={form.originalBags}
        commodityHamaliRate={form.centralizedHamaliRate}
        grnNumber={grn.grnNumber}
        submitting={submitting}
        alwaysShowBagInputs={true}
        stockLabelPrefix="Repacked Stock"
        hamaliLabel="Labor / Hamali Charge:"
      />

      <GrnSortingStep2Fields
        grn={grn}
        submitting={submitting}
        destinationChamber={form.destinationChamber}
        onDestinationChamberChange={form.setDestinationChamber}
        partyMark={form.partyMark}
        onPartyMarkChange={form.setPartyMark}
        referenceWeight={form.referenceWeight}
        onReferenceWeightChange={form.setReferenceWeight}
        isCustomerAgreed={form.isCustomerAgreed}
        laborRate={form.laborRate}
        remarks={form.remarks}
        onRemarksChange={form.setRemarks}
      />

      <label htmlFor="repack-physical-activity-confirm" style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)', cursor: 'pointer' }}>
        <input
          id="repack-physical-activity-confirm" type="checkbox"
          checked={form.physicalRepackConfirmed}
          onChange={(e) => form.setPhysicalRepackConfirmed(e.target.checked)}
        />
        <span>Confirm actual physical repacking / rebagging happened on this stock (for outward deliveries use Deliveries → Outward instead).</span>
      </label>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'var(--space-2)' }}>
        <Button variant="outline" size="sm" onClick={onBack} disabled={submitting}>← Back to Sorting Step</Button>
        <Button id="execute-repack-btn" type="submit" variant="primary" size="sm" isLoading={submitting} disabled={submitting || !form.physicalRepackConfirmed}>
          {form.isCustomerAgreed ? 'Execute & Generate Hamali Bill' : 'Confirm Without Hamali Charge'}
        </Button>
      </div>
    </form>
  );
}
