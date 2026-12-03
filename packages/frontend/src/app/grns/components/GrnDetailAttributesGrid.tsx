'use client';

import React, { useMemo } from 'react';
import { type Grn, type InternalMovementRecord } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { extractOwnershipTransferDate, parseOwnershipTransferDisplayInfo } from '@/app/rent/hooks/rentDisplay.helper';
import {
  cleanRemarks,
  deriveMergedAttributes,
  extractMergedDetails,
  findMergedDestinationGrn,
  formatDetailLongDate,
  formatDetailShortDate,
  getLoanBadgeInfo,
  resolveDetailDisplayBagType,
} from './grnDetailModal.helper';
import { GrnDetailSecondaryCells } from './GrnDetailSecondaryCells';
import styles from '../page.module.css';

interface GrnDetailAttributesGridProps {
  grn: Grn;
  allGrns?: Grn[];
  movements?: InternalMovementRecord[] | null;
}

export function GrnDetailAttributesGrid({ grn, allGrns = [], movements }: GrnDetailAttributesGridProps) {
  const mergedDetails = useMemo(() => extractMergedDetails(grn, allGrns), [grn, allGrns]);
  const hasMerged = mergedDetails.length > 0;
  const transferInfo = useMemo(() => parseOwnershipTransferDisplayInfo(grn.remarks), [grn.remarks]);
  const transferDate = useMemo(() => extractOwnershipTransferDate(grn.remarks), [grn.remarks]);
  const loanInfo = useMemo(() => getLoanBadgeInfo(grn, hasMerged), [grn, hasMerged]);
  const cleanedRemarks = useMemo(() => cleanRemarks(grn.remarks), [grn.remarks]);
  const { mergedChambers, mergedStorageMarks, mergedPartyMarks, bagsBreakdown } = useMemo(
    () => deriveMergedAttributes(grn, mergedDetails),
    [grn, mergedDetails],
  );
  const destinationGrn = useMemo(() => findMergedDestinationGrn(grn, allGrns), [grn, allGrns]);
  const displayBagType = useMemo(
    () => resolveDetailDisplayBagType(grn, destinationGrn, movements),
    [grn, destinationGrn, movements],
  );

  return (
    <div className={styles.detailGrid}>
      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>
          {grn.mergedAt || transferInfo?.isTransferred ? 'Original Inward Date' : 'Inward Date'}
        </span>
        <span className={styles.detailValue}>{formatDetailLongDate(grn.date)}</span>
      </div>

      {grn.mergedAt && (
        <div className={styles.detailItem}>
          <span className={styles.detailLabel}>Latest Merged Inward Date</span>
          <span className={styles.detailValue}>
            <strong style={{ color: 'var(--color-primary-text)' }}>{formatDetailLongDate(grn.mergedAt)}</strong>
          </span>
        </div>
      )}

      {transferDate && (
        <div className={styles.detailItem}>
          <span className={styles.detailLabel}>Ownership Transfer Inward Date</span>
          <span className={styles.detailValue}>
            <strong style={{ color: 'var(--color-primary-text)' }}>{formatDetailLongDate(transferDate)}</strong>
          </span>
        </div>
      )}

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Physical Status</span>
        <span className={styles.detailValue}>
          {grn.status === 'CLOSED' ? (
            grn.mergedIntoGrnNumber || grn.mergedIntoGrnId ? (
              <Badge variant="danger">Merged → {grn.mergedIntoGrnNumber || 'Destination'}</Badge>
            ) : (
              <Badge variant="danger">Outward (Fully Delivered)</Badge>
            )
          ) : (
            <Badge variant={grn.status === 'OPEN' ? 'success' : 'neutral'}>{grn.status}</Badge>
          )}
        </span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Bond Number</span>
        <span className={styles.detailValue}>
          {loanInfo.bondNumberDisplay !== 'None' ? (
            <strong style={{ color: 'var(--color-primary-text)' }}>{loanInfo.bondNumberDisplay}</strong>
          ) : (
            'None'
          )}
        </span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Loan Status</span>
        <span className={styles.detailValue}>
          <Badge variant={loanInfo.variant}>{loanInfo.text}</Badge>
          {grn.loanStatus === 'TAKEN' && grn.loanTakenAt && (
            <span className={styles.mergedSubValue}> ({formatDetailShortDate(grn.loanTakenAt)})</span>
          )}
          {grn.loanStatus === 'CLEARED' && grn.loanClearedAt && (
            <span className={styles.mergedSubValue}> (Cleared: {formatDetailShortDate(grn.loanClearedAt)})</span>
          )}
        </span>
      </div>

      <GrnDetailSecondaryCells
        grn={grn}
        mergedChambers={mergedChambers}
        bagsBreakdown={bagsBreakdown}
        displayBagType={displayBagType}
        mergedStorageMarks={mergedStorageMarks}
        mergedPartyMarks={mergedPartyMarks}
        cleanedRemarks={cleanedRemarks}
      />
    </div>
  );
}
