'use client';

import React, { useMemo, useState } from 'react';
import { formatDisplayBagType, seasonYearForInwardDate, type Grn } from '@cold-storage/contracts';
import { Button, Input } from '@/components/ui';
import { MergeSourceTable } from './MergeSourceTable';
import { MergeStep1TargetCard } from './MergeStep1TargetCard';
import { SelectedSourcesPanel } from './SelectedSourcesPanel';
import { WizardStepActions } from './WizardStepActions';
import modalStyles from './InternalMovementModal.module.css';
import lotStyles from './MergeLotCard.module.css';
import stepStyles from './MergeStep1Batches.module.css';

interface MergeStep1BatchesProps {
  openGrns: Grn[]; targetOptions?: Grn[]; targetGrnId: string; onTargetGrnChange: (id: string) => void;
  targetGrn: Grn; targetSeason: number; targetCurrentRemaining: number; isTargetHybrid: boolean;
  eligibleSources: Grn[]; selectedSourceIds: string[]; selectedSources: Grn[]; totalSourceBags: number;
  futureSeasonCount: number; submitting: boolean; recommendedSwitchGrn?: Grn | null;
  onSwitchTarget?: (targetId: string) => void; onToggleSource: (id: string) => void; onNext: () => void;
  initiatingGrnId?: string;
  hasMixedBagFamilies?: boolean;
}

export function MergeStep1Batches({
  openGrns, targetOptions, targetGrnId, onTargetGrnChange, targetGrn, targetSeason,
  targetCurrentRemaining, isTargetHybrid, eligibleSources, selectedSourceIds, selectedSources,
  totalSourceBags, futureSeasonCount, submitting, recommendedSwitchGrn, onSwitchTarget,
  onToggleSource, onNext, initiatingGrnId, hasMixedBagFamilies,
}: MergeStep1BatchesProps) {
  const [sourceSearch, setSourceSearch] = useState('');
  const targetOptionsList = useMemo(() => targetOptions ?? openGrns, [targetOptions, openGrns]);

  const filteredSourceList = useMemo(() => {
    if (!sourceSearch.trim()) return eligibleSources;
    const q = sourceSearch.trim().toLowerCase();
    return eligibleSources.filter((g) =>
      g.grnNumber.toLowerCase().includes(q) ||
      g.customerName.toLowerCase().includes(q) ||
      g.commodityName.toLowerCase().includes(q),
    );
  }, [eligibleSources, sourceSearch]);

  const targetDisplayType = formatDisplayBagType({
    bagType: targetGrn.bagType,
    smallBags: targetGrn.smallBags,
    bigBags: targetGrn.bigBags,
    isHybrid: isTargetHybrid,
    isCompositionVerified: targetGrn.isCompositionVerified,
  });

  return (
    <div className={lotStyles.stepStackWide}>
      <MergeStep1TargetCard
        targetOptionsList={targetOptionsList}
        targetGrnId={targetGrnId}
        onTargetGrnChange={onTargetGrnChange}
        targetGrn={targetGrn}
        targetSeason={targetSeason}
        targetCurrentRemaining={targetCurrentRemaining}
        targetDisplayType={targetDisplayType}
        submitting={submitting}
      />

      <div className={lotStyles.lotCard}>
        <div>
          <div className={lotStyles.stepTitleSm}>2. Select Source GRN(s) to Merge</div>
          <div className={lotStyles.stepSubtitleXs}>
            Choose one or more source GRNs to consolidate into GRN #{targetGrn.grnNumber}. These GRNs will be closed upon merge.
          </div>
        </div>

        <SelectedSourcesPanel
          selectedSources={selectedSources}
          totalSourceBags={totalSourceBags}
          onDeselectSource={onToggleSource}
        />

        <div className={lotStyles.headerLeft}>
          <div className={lotStyles.flex1}>
            <Input
              id="source-grn-search"
              type="search"
              placeholder="Search source lots by GRN #, Customer, or Commodity..."
              value={sourceSearch}
              onChange={(e) => setSourceSearch(e.target.value)}
              disabled={submitting}
              aria-label="Filter Source GRNs"
            />
          </div>
          {sourceSearch.trim() && (
            <span className={lotStyles.tableCellMuted}>
              Showing {filteredSourceList.length} of {eligibleSources.length}
            </span>
          )}
        </div>

        {futureSeasonCount > 0 && (
          <div className={modalStyles.noticeBox} style={{ color: 'var(--color-warning-text)', borderColor: 'var(--color-warning)', display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
            <div>
              Notice: {futureSeasonCount} future-season batch{futureSeasonCount === 1 ? '' : 'es'} in this facility {futureSeasonCount === 1 ? 'is' : 'are'} hidden — only batches received in Season {targetSeason} or earlier can merge into this GRN.
            </div>
            {recommendedSwitchGrn && onSwitchTarget && (
              <div className={lotStyles.headerLeft}>
                <span className={lotStyles.summaryStatMuted}>
                  Merge forward into Season {seasonYearForInwardDate(recommendedSwitchGrn.date)}:
                </span>
                <Button type="button" variant="outline" size="sm" onClick={() => onSwitchTarget(recommendedSwitchGrn.id)} disabled={submitting}>
                  Set {recommendedSwitchGrn.grnNumber} (Season {seasonYearForInwardDate(recommendedSwitchGrn.date)}) as Target
                </Button>
              </div>
            )}
          </div>
        )}

        <div className={stepStyles.sourceTableScrollContainer}>
          <MergeSourceTable
            eligibleSources={filteredSourceList}
            selectedSourceIds={selectedSourceIds}
            targetGrnDate={targetGrn.date}
            submitting={submitting}
            onToggleSource={onToggleSource}
            initiatingGrnId={initiatingGrnId}
            targetGrnId={targetGrnId}
          />
        </div>
      </div>

      {hasMixedBagFamilies && (
        <div className={modalStyles.noticeBox} style={{ color: 'var(--color-warning-text)', borderColor: 'var(--color-warning)' }}>
          Notice: Selected lots mix Hybrid and S/B bag types. Merging without repacking is blocked — enable Consolidated Repack in Step 4 or repack one lot beforehand.
        </div>
      )}

      <WizardStepActions
        stepInfoText="Step 1 of 4 • Select target GRN and source lot(s) to merge"
        onNext={onNext}
        nextLabel="Next: Confirm Bag Type & History"
        disabled={selectedSourceIds.length === 0}
        submitting={submitting}
      />
    </div>
  );
}
