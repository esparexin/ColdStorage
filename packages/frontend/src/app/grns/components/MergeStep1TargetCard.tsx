'use client';

import React from 'react';
import type { Grn } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { DestinationGrnCombobox } from './DestinationGrnCombobox';
import modalStyles from './InternalMovementModal.module.css';
import lotStyles from './MergeLotCard.module.css';

interface MergeStep1TargetCardProps {
  targetOptionsList: Grn[];
  targetGrnId: string;
  onTargetGrnChange: (id: string) => void;
  targetGrn: Grn;
  targetSeason: number;
  targetCurrentRemaining: number;
  targetDisplayType: string;
  submitting: boolean;
}

export function MergeStep1TargetCard({
  targetOptionsList,
  targetGrnId,
  onTargetGrnChange,
  targetGrn,
  targetSeason,
  targetCurrentRemaining,
  targetDisplayType,
  submitting,
}: MergeStep1TargetCardProps) {
  return (
    <div className={lotStyles.lotCard}>
      <div className={lotStyles.headerRow}>
        <div>
          <div className={lotStyles.stepTitleSm}>1. Target GRN (Merge Destination)</div>
          <div className={lotStyles.stepSubtitleXs}>
            This GRN remains open and receives all stock from the merged source lots.
          </div>
        </div>
        <Badge variant="primary">Receiving Lot</Badge>
      </div>

      <DestinationGrnCombobox
        targetOptions={targetOptionsList}
        targetGrnId={targetGrnId}
        onSelectTarget={onTargetGrnChange}
        disabled={submitting}
      />

      <div className={lotStyles.targetMetaGrid}>
        <div className={modalStyles.metaItem}>
          <span className={modalStyles.metaLabel}>Customer</span>
          <span className={modalStyles.metaValue}>{targetGrn.customerName}</span>
        </div>
        <div className={modalStyles.metaItem}>
          <span className={modalStyles.metaLabel}>Commodity / Chamber</span>
          <span className={modalStyles.metaValue}>{targetGrn.commodityName} (Ch. {targetGrn.chamber})</span>
        </div>
        <div className={modalStyles.metaItem}>
          <span className={modalStyles.metaLabel}>Current Stock</span>
          <span className={`${modalStyles.metaValue} ${lotStyles.inlineIconRow}`}>
            <span>{targetCurrentRemaining} Bags</span>
            {targetDisplayType !== 'Unconfirmed' && targetDisplayType !== 'N/A' && (
              <Badge variant="neutral">{targetDisplayType}</Badge>
            )}
          </span>
        </div>
        <div className={modalStyles.metaItem}>
          <span className={modalStyles.metaLabel}>Applicable Season</span>
          <span className={modalStyles.metaValue}>Season {targetSeason}</span>
        </div>
      </div>
    </div>
  );
}
