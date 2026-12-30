'use client';

import React, { useMemo } from 'react';
import { Package, ShieldCheck } from 'lucide-react';
import { isHybridBagCategory, resolveHybridAgreement, resolveRepackedLockedPeriodKeys, type Commodity, type Grn, type RentSummaryDto } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { HybridYearlyRateAdjustments } from '@/components/rent/HybridYearlyRateAdjustments';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { MergeBagTypeFields } from './MergeBagTypeFields';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import { MergeSourceGrnCard } from './MergeSourceGrnCard';
import { deriveTargetStep2Summary } from './mergeStep2.helper';
import { WizardStepActions } from './WizardStepActions';
import styles from './InternalMovementModal.module.css';
import lotStyles from './MergeLotCard.module.css';

interface MergeStep2BagTypeProps {
  sourceConfirmations: Record<string, BagConfirmationValue>;
  onSourceConfirmationChange: (grnId: string, patch: Partial<BagConfirmationValue>) => void;
  targetConfirmation?: BagConfirmationValue;
  onTargetConfirmationChange?: (patch: Partial<BagConfirmationValue>) => void;
  totalSourceBags: number;
  movementDate: string;
  selectedSources: Grn[];
  commodityHamaliRate: number;
  targetGrn: Grn;
  targetSeason: number;
  targetCurrentRemaining: number;
  isTargetHybrid: boolean;
  targetGrnDate?: Date | string | null;
  commodities?: Commodity[];
  submitting: boolean;
  onBack: () => void;
  onNext: () => void;
  sourceRentSummaries?: Record<string, RentSummaryDto>;
}

export function MergeStep2BagType({
  sourceConfirmations,
  onSourceConfirmationChange,
  targetConfirmation,
  onTargetConfirmationChange,
  totalSourceBags,
  movementDate,
  selectedSources,
  commodityHamaliRate,
  targetGrn,
  targetSeason,
  targetCurrentRemaining,
  isTargetHybrid,
  targetGrnDate,
  commodities,
  submitting,
  onBack,
  onNext,
  sourceRentSummaries,
}: MergeStep2BagTypeProps) {
  const totalConsolidatedBags = targetCurrentRemaining + totalSourceBags;
  const {
    effectiveTargetRentType,
    targetRates,
    isTargetLiveSubscription,
    isTargetConfirmed,
    confirmedClassificationLabel,
  } = useMemo(
    () => deriveTargetStep2Summary({
      targetGrn, targetConfirmation, targetCurrentRemaining, isTargetHybrid, movementDate, commodities,
    }),
    [targetGrn, targetConfirmation, targetCurrentRemaining, isTargetHybrid, movementDate, commodities],
  );

  return (
    <div className={lotStyles.stepStack}>
      <div className={styles.compactCard}>
        <div className={`${styles.cardHeader} ${lotStyles.headerRow}`}>
          <span className={lotStyles.inlineIconRow}>
            <Package size={14} aria-hidden="true" />
            <span>Step 2: Bag Type &amp; History</span>
          </span>
          <div className={lotStyles.headerRight}>
            <Badge variant="neutral">{totalConsolidatedBags} Consolidated Bags</Badge>
          </div>
        </div>
      </div>

      <div className={lotStyles.stepStack}>
        <div className={lotStyles.lotCard} id={`destination-card-${targetGrn.id}`}>
          <MergeLotHeaderStrip
            title={`Target GRN #${targetGrn.grnNumber}`}
            customerName={targetGrn.customerName}
            inwardDate={targetGrn.date}
            bags={targetCurrentRemaining}
            leadingIcon={<ShieldCheck size={16} aria-hidden="true" style={{ color: 'var(--color-primary)' }} />}
            rightBadges={
              <>
                <Badge variant="neutral">Season {targetSeason}</Badge>
                {isTargetLiveSubscription ? <Badge variant="success">Active Subscription (₹0 Merge Dues)</Badge> : null}
              </>
            }
          />

          <div className={lotStyles.metaGrid}>
            <div>
              <span className={lotStyles.metaMutedLabel}>Commodity / Chamber</span>
              <span className={lotStyles.metaValueMedium}>{targetGrn.commodityName} (Ch. {targetGrn.chamber})</span>
            </div>
            <div>
              <span className={lotStyles.metaMutedLabel}>Bag Classification</span>
              <span className={lotStyles.badgeSlot}>
                <Badge variant={isTargetConfirmed ? 'success' : 'warning'}>{confirmedClassificationLabel}</Badge>
              </span>
            </div>
            <div>
              <span className={lotStyles.metaMutedLabel}>Active Subscription</span>
              <span className={lotStyles.metaValueMedium}>{effectiveTargetRentType}</span>
            </div>
          </div>

          {!isTargetHybrid && !targetGrn.isCompositionVerified && targetConfirmation && onTargetConfirmationChange && (
            <div className={lotStyles.targetConfigWrap}>
              <div className={lotStyles.targetConfigTitle}>Bag Type Configuration</div>
              <MergeBagTypeFields idPrefix={`target-${targetGrn.id}`} value={targetConfirmation} onChange={onTargetConfirmationChange} totalMovedBags={targetCurrentRemaining} rentType={effectiveTargetRentType} inwardDate={targetGrn.date} movementDate={movementDate} submitting={submitting} rates={targetRates} sourceBagType={targetGrn.bagType} />
            </div>
          )}
          {(isTargetHybrid || isHybridBagCategory(targetConfirmation?.category)) && targetConfirmation && onTargetConfirmationChange && (
            <HybridYearlyRateAdjustments
              rentType={effectiveTargetRentType} inwardDate={targetGrn.date} operationalDate={movementDate}
              completedRentThrough={targetGrn.completedRentThrough} completedOnly lockedPeriodKeys={resolveRepackedLockedPeriodKeys(targetGrn)}
              baseSeasonalRate={typeof targetConfirmation.seasonalBagPrice === 'number' ? targetConfirmation.seasonalBagPrice : (resolveHybridAgreement(targetGrn).seasonalRate ?? targetGrn.bagPrice)}
              baseMonthlyRate={typeof targetConfirmation.monthlyBagPrice === 'number' ? targetConfirmation.monthlyBagPrice : (resolveHybridAgreement(targetGrn).monthlyRate ?? targetGrn.bagPrice)}
              value={targetConfirmation.yearlyHybridRates} readOnly={submitting}
              onChange={(yearlyHybridRates) => onTargetConfirmationChange({ yearlyHybridRates })}
            />
          )}
        </div>

        {selectedSources.map((source) => (
          <MergeSourceGrnCard key={source.id} source={source} confirmation={sourceConfirmations[source.id]} onConfirmationChange={(patch) => onSourceConfirmationChange(source.id, patch)} movementDate={movementDate} submitting={submitting} commodityHamaliRate={commodityHamaliRate} targetGrnDate={targetGrnDate} summary={sourceRentSummaries?.[source.id]} commodity={commodities?.find((c) => c.id === source.commodityId)} />
        ))}
      </div>

      <WizardStepActions
        onBack={onBack} backLabel="Back to Batches" onNext={onNext} nextLabel="Next: Rent Settlement Decision" submitting={submitting}
      />
    </div>
  );
}
