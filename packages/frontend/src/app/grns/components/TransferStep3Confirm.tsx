'use client';

import React from 'react';
import { UserCheck } from 'lucide-react';
import {
  isHybridBagCategory, resolveActiveGrnRateType, resolveEffectiveGrnRentType,
  type Commodity, type Customer, type Grn, type OperationalBagType,
  type OutwardBagCategory, type TransferPaymentDecision,
} from '@cold-storage/contracts';
import { Badge, Input } from '@/components/ui';
import { MovementSettlementDecisionSection } from './MovementSettlementDecisionSection';
import { TransferStep4RepackSection } from './TransferStep4RepackSection';
import { resolveTransferRates, runningStorageRates } from './transferRentRates.helper';
import { WizardStepActions } from './WizardStepActions';
import { buildTransferOverviewRows } from './transferStep3Summary.helper';
import styles from './InternalMovementModal.module.css';

interface TransferStep3ConfirmProps {
  currentGrn: Grn; selectedNewCustomer?: Customer; commodity?: Commodity; remainingBags: number;
  confirmedSmallBags?: number | ''; confirmedBigBags?: number | ''; sourceBagCategory: OutwardBagCategory | '';
  destinationChamber: string; onDestinationChamberChange: (val: string) => void;
  partyMark: string; onPartyMarkChange: (val: string) => void;
  repackMode: boolean; onRepackModeChange: (active: boolean) => void;
  repackBagType: OperationalBagType; onRepackBagTypeChange: (type: OperationalBagType) => void;
  repackSmall: number | ''; onRepackSmallChange: (val: number | '') => void;
  repackBig: number | ''; onRepackBigChange: (val: number | '') => void;
  repackQuantity: number | ''; onRepackQuantityChange: (val: number | '') => void;
  repackSeasonalBagPrice: number | ''; onRepackSeasonalBagPriceChange: (val: number | '') => void;
  repackMonthlyBagPrice: number | ''; onRepackMonthlyBagPriceChange: (val: number | '') => void;
  referenceWeight: number | ''; onReferenceWeightChange: (val: number | '') => void;
  movementDate: string; onMovementDateChange: (val: string) => void;
  hamaliRate?: number | null; hamaliAmount?: number; commodityHamaliRate?: number;
  assessedRent: number; totalPaid: number; effectiveDue: number; decision: TransferPaymentDecision;
  onDecisionChange?: (d: TransferPaymentDecision) => void;
  reason: string; onReasonChange: (r: string) => void;
  remarks: string; onRemarksChange: (r: string) => void;
  submitting: boolean; onBack: () => void;
}

export function TransferStep3Confirm(props: TransferStep3ConfirmProps) {
  const {
    currentGrn, selectedNewCustomer, commodity, remainingBags, confirmedSmallBags, confirmedBigBags,
    sourceBagCategory, destinationChamber, onDestinationChamberChange, partyMark, onPartyMarkChange,
    repackMode, onRepackModeChange, repackBagType, onRepackBagTypeChange,
    repackSmall, onRepackSmallChange, repackBig, onRepackBigChange, repackQuantity, onRepackQuantityChange,
    repackSeasonalBagPrice, onRepackSeasonalBagPriceChange, repackMonthlyBagPrice, onRepackMonthlyBagPriceChange,
    referenceWeight, onReferenceWeightChange, movementDate, onMovementDateChange,
    hamaliRate, hamaliAmount, commodityHamaliRate = 0, assessedRent, totalPaid, effectiveDue, decision,
    onDecisionChange, reason, onReasonChange, remarks, onRemarksChange, submitting, onBack,
  } = props;
  const isHybrid = isHybridBagCategory(sourceBagCategory) || isHybridBagCategory(currentGrn.bagType);
  const resolvedChamber = (destinationChamber || currentGrn.chamber).trim() || currentGrn.chamber;
  const agreement = resolveEffectiveGrnRentType({
    rentType: currentGrn.rentType, inwardDate: currentGrn.date, asOfDate: movementDate,
  });
  const { seasonalRates, monthlyRates } = resolveTransferRates(currentGrn, commodity);
  const activeType = resolveActiveGrnRateType({ rentType: agreement, asOfDate: movementDate });
  const effectiveRates = runningStorageRates(currentGrn, commodity, movementDate) ?? (activeType === 'Monthly' ? monthlyRates : seasonalRates);
  const overviewRows = buildTransferOverviewRows({
    currentGrn, newCustomerName: selectedNewCustomer?.name, remainingBags,
    confirmedSmallBags, confirmedBigBags, isHybrid, resolvedChamber,
    hamaliRate, hamaliAmount, assessedRent, totalPaid, effectiveDue, decision, movementDate,
    repackMode, repackBagType, repackSmall, repackBig, repackQuantity, commodityHamaliRate,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <TransferStep4RepackSection
        grnNumber={currentGrn.grnNumber} destinationChamber={destinationChamber} onDestinationChamberChange={onDestinationChamberChange}
        partyMark={partyMark} onPartyMarkChange={onPartyMarkChange} storageMark={currentGrn.storageMark || currentGrn.grnNumber}
        repackMode={repackMode} onRepackModeChange={onRepackModeChange} repackBagType={repackBagType} onRepackBagTypeChange={onRepackBagTypeChange}
        repackSmall={repackSmall} onRepackSmallChange={onRepackSmallChange} repackBig={repackBig} onRepackBigChange={onRepackBigChange}
        repackQuantity={repackQuantity} onRepackQuantityChange={onRepackQuantityChange}
        repackSeasonalBagPrice={repackSeasonalBagPrice} onRepackSeasonalBagPriceChange={onRepackSeasonalBagPriceChange}
        repackMonthlyBagPrice={repackMonthlyBagPrice} onRepackMonthlyBagPriceChange={onRepackMonthlyBagPriceChange}
        referenceWeight={referenceWeight} onReferenceWeightChange={onReferenceWeightChange}
        movementDate={movementDate} onMovementDateChange={onMovementDateChange}
        targetSmallRate={effectiveRates.small} targetBigRate={effectiveRates.big}
        targetGrnRentType={agreement} remainingBags={remainingBags}
        commodityHamaliRate={commodityHamaliRate} submitting={submitting}
      />
      {repackMode && effectiveDue <= 0 && onDecisionChange && (
        <MovementSettlementDecisionSection
          pendingAmount={effectiveDue}
          decision={decision}
          onDecisionChange={onDecisionChange}
          disabled={submitting}
          transfereeOrTargetName={selectedNewCustomer?.name}
          forceShowDecision
          decisionHint="Choose who is billed for the prior stock's Old-Bags Bill prior to Repack (Repacking Bill and new stock rent stay with New Customer):"
        />
      )}
      <div className={styles.reviewGrid}>
        <div className={styles.compactCard}>
          <div className={styles.cardHeader}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1-5)' }}>
              <UserCheck size={14} aria-hidden="true" />
              <span>Transfer Overview</span>
            </span>
            <Badge variant="primary">Transfer</Badge>
          </div>
          {overviewRows.map((row) => (
            <div key={row.label} className={styles.detailRow} style={row.dashedTop ? { borderTop: '1px dashed var(--color-border)', paddingTop: 'var(--space-1)' } : undefined}>
              <span className={styles.detailLabel}>{row.label}</span>
              <span className={styles.detailValue} style={{ ...(row.primaryValue ? { color: 'var(--color-primary-text)' } : undefined), ...(row.boldValue ? { fontWeight: 'var(--font-bold)' } : undefined) }}>
                {row.badgeVariant ? <Badge variant={row.badgeVariant}>{row.value}</Badge> : row.value}
              </span>
            </div>
          ))}
        </div>
        <div className={styles.compactCard}>
          <div className={styles.cardHeader}>
            <span>Governance & Audit</span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-danger-text)' }}>*Required</span>
          </div>
          <Input id="transfer-reason" label="Audit Reason (min 5 chars)" placeholder="e.g. Sale of lot / Farmer transfer" value={reason} onChange={(e) => onReasonChange(e.target.value)} disabled={submitting} required />
          <div className={styles.formSection}>
            <label htmlFor="transfer-remarks" className={styles.inputLabel}>Additional Remarks (Optional)</label>
            <textarea id="transfer-remarks" aria-label="Additional Remarks" rows={2} className={styles.textarea} placeholder="Internal notes..." value={remarks} onChange={(e) => onRemarksChange(e.target.value)} disabled={submitting} />
          </div>
          <div className={styles.noticeBox}>New owner must clear all outstanding GRN obligations prior to dispatch/delivery.</div>
        </div>
      </div>
      <WizardStepActions onBack={onBack} backLabel="Back to Rent & Dues" isSubmitStep submitLabel={repackMode ? 'Transfer & Generate Repack Bill' : 'Transfer Ownership'} submitting={submitting} />
    </div>
  );
}
