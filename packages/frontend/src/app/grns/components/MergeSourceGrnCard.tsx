'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Package } from 'lucide-react';
import {
  resolveActiveGrnRateType, resolveEffectiveGrnRentType, resolveHybridAgreement, resolveMovementBillingClassification, resolveRepackedLockedPeriodKeys, toExcludedPeriodKeys,
  type Commodity, type Grn, type RentSummaryDto,
} from '@cold-storage/contracts';
import { Badge, Button } from '@/components/ui';
import { HybridYearlyRateAdjustments } from '@/components/rent/HybridYearlyRateAdjustments';
import { MergeBagTypeFields } from './MergeBagTypeFields';
import { MergeLotHeaderStrip } from './MergeLotHeaderStrip';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { resolveTransferRates } from './transferRentRates.helper';
import { formatGrnSeasonLabel } from './mergeSeasonDisplay.helper';
import styles from './InternalMovementModal.module.css';
import lotStyles from './MergeLotCard.module.css';

export interface MergeSourceGrnCardProps {
  source: Grn;
  confirmation: BagConfirmationValue;
  onConfirmationChange: (patch: Partial<BagConfirmationValue>) => void;
  movementDate: string;
  submitting: boolean;
  commodityHamaliRate: number;
  targetGrnDate?: Date | string | null;
  summary?: RentSummaryDto | null;
  commodity?: Pick<Commodity, 'rates'> | null;
}

export function MergeSourceGrnCard({
  source, confirmation, onConfirmationChange, movementDate, submitting,
  commodityHamaliRate, targetGrnDate, summary, commodity,
}: MergeSourceGrnCardProps) {
  const [isCardExpanded, setIsCardExpanded] = useState(true);
  const [isBagTypeExpanded, setIsBagTypeExpanded] = useState(true);
  const sourceBags = source.closingBags ?? source.bags;
  const effectiveSourceRentType = useMemo(
    () => resolveEffectiveGrnRentType({ rentType: source.rentType, inwardDate: source.date, asOfDate: movementDate }),
    [source.rentType, source.date, movementDate],
  );
  const { seasonalRates, monthlyRates } = useMemo(
    () => resolveTransferRates(source, commodity, movementDate),
    [source, commodity, movementDate],
  );
  const activeType = resolveActiveGrnRateType({ rentType: effectiveSourceRentType, asOfDate: movementDate });
  const effectiveRates = activeType === 'Monthly' ? monthlyRates : seasonalRates;

  const rentCalc = useMemo(
    () => calculateMergeSourceRentSummary({
      source, confirmation, movementDate, commodityHamaliRate, targetGrnDate, summary, commodity,
    }),
    [source, confirmation, movementDate, commodityHamaliRate, targetGrnDate, summary, commodity],
  );

  const isConfirmed = rentCalc.isConfirmed;
  const isDbCompositionLocked = Boolean(source.isCompositionVerified);
  const billing = resolveMovementBillingClassification({
    isCompositionVerified: source.isCompositionVerified, bagType: source.bagType,
    hamaliSnapshotAmount: source.hamaliAmount, computedHamaliAmount: rentCalc.hamaliAmount,
    totalBillAmount: rentCalc.totalAmountToPay, totalPaid: summary?.totalPaid ?? 0,
  });

  return (
    <div className={styles.compactCard} id={`source-card-${source.id}`}>
      <MergeLotHeaderStrip
        title={`Source GRN #${source.grnNumber}`}
        customerName={source.customerName || 'CUSTOMER'}
        inwardDate={source.date}
        bags={sourceBags}
        leadingIcon={<Package size={14} aria-hidden="true" />}
        rightBadges={
          <>
            <Badge variant="neutral">{formatGrnSeasonLabel(source.date)}</Badge>
            {billing.lotClassification === 'TYPE_2_VERIFIED' && (
              <Badge variant={billing.lotBadgeVariant}>{billing.lotBadgeLabel}</Badge>
            )}
          </>
        }
        bordered
        isCardExpanded={isCardExpanded}
        onToggleExpand={() => setIsCardExpanded((prev) => !prev)}
        expandAriaLabel={isCardExpanded ? `Collapse GRN #${source.grnNumber}` : `Expand GRN #${source.grnNumber}`}
      />

      {isCardExpanded && (
        <div className={lotStyles.stepStack}>
          <div className={lotStyles.metaGrid}>
            <div>
              <span className={lotStyles.metaMutedLabel}>Commodity / Chamber</span>
              <span className={lotStyles.metaValueMedium}>{source.commodityName || '—'} (Ch. {source.chamber || '—'})</span>
            </div>
            <div>
              <span className={lotStyles.metaMutedLabel}>Bag Classification</span>
              <span className={lotStyles.badgeSlot}>
                <Badge variant={isConfirmed ? 'success' : 'warning'}>
                  {isConfirmed ? `Confirmed: ${rentCalc.bagCountLabel}` : 'Awaiting Bag Confirmation'}
                </Badge>
              </span>
            </div>
            <div>
              <span className={lotStyles.metaMutedLabel}>Active Subscription</span>
              <span className={lotStyles.metaValueMedium}>{activeType}</span>
            </div>
          </div>

          {(!isDbCompositionLocked || rentCalc.isHybrid) && (
            <div className={lotStyles.bagConfigBox}>
              <div className={`${lotStyles.bagConfigHeader} ${isBagTypeExpanded ? lotStyles.bagConfigHeaderOpen : ''}`} onClick={() => setIsBagTypeExpanded((prev) => !prev)}>
                <div className={lotStyles.inlineIconRow}>
                  <Button type="button" variant="ghost" size="sm" aria-label={isBagTypeExpanded ? `Collapse Bag Type for GRN #${source.grnNumber}` : `Expand Bag Type for GRN #${source.grnNumber}`} className={lotStyles.expandGhostBtn}>
                    {isBagTypeExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </Button>
                  <span className={lotStyles.bagConfigTitle}>Bag Configuration</span>
                </div>
              </div>
              {isBagTypeExpanded && (
                <div className={lotStyles.bagConfigBody}>
                  <MergeBagTypeFields idPrefix={`source-${source.id}`} value={confirmation} onChange={onConfirmationChange} totalMovedBags={sourceBags} rentType={effectiveSourceRentType} inwardDate={source.date} movementDate={movementDate} submitting={submitting} rates={effectiveRates} sourceBagType={source.bagType} isConfirmed={isDbCompositionLocked} />
                  {rentCalc.isHybrid && (
                    <HybridYearlyRateAdjustments
                      rentType={effectiveSourceRentType} inwardDate={source.date} operationalDate={movementDate}
                      completedRentThrough={source.completedRentThrough} excludePeriodKeys={toExcludedPeriodKeys(summary?.extensions ?? [])}
                      completedOnly lockedPeriodKeys={resolveRepackedLockedPeriodKeys(source)}
                      baseSeasonalRate={typeof confirmation.seasonalBagPrice === 'number' ? confirmation.seasonalBagPrice : (resolveHybridAgreement(source).seasonalRate ?? source.bagPrice)}
                      baseMonthlyRate={typeof confirmation.monthlyBagPrice === 'number' ? confirmation.monthlyBagPrice : (resolveHybridAgreement(source).monthlyRate ?? source.bagPrice)}
                      value={confirmation.yearlyHybridRates} readOnly={submitting}
                      onChange={(yearlyHybridRates) => onConfirmationChange({ yearlyHybridRates })}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
