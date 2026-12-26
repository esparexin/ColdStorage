'use client';

import React from 'react';
import type { Grn } from '@cold-storage/contracts';
import { formatAgreedRatesDisplay, formatRentStructureDisplay } from './grnDetailModal.helper';
import styles from '../page.module.css';

interface GrnDetailSecondaryCellsProps {
  grn: Grn;
  mergedChambers: string[];
  bagsBreakdown: string | null;
  displayBagType: string;
  mergedStorageMarks: string[];
  mergedPartyMarks: string[];
  cleanedRemarks: string;
}

export function GrnDetailSecondaryCells({
  grn,
  mergedChambers,
  bagsBreakdown,
  displayBagType,
  mergedStorageMarks,
  mergedPartyMarks,
  cleanedRemarks,
}: GrnDetailSecondaryCellsProps) {
  const agreedRates = formatAgreedRatesDisplay(grn);

  return (
    <>
      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Customer</span>
        <span className={styles.detailValue}>{grn.customerName}</span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Commodity</span>
        <span className={styles.detailValue}>{grn.commodityName}</span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Chamber</span>
        <span className={styles.detailValue}>
          <strong>{grn.chamber}</strong>
          {mergedChambers.length > 0 && (
            <span className={styles.mergedSubValue}> ({mergedChambers.join(', ')})</span>
          )}
        </span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Total Bags</span>
        <span className={styles.detailValue}>
          <strong>{grn.bags.toLocaleString('en-IN')} bags</strong>
          {bagsBreakdown && <span className={styles.mergedSubValue}> ({bagsBreakdown})</span>}
          {grn.netDeliveredBags != null && grn.netDeliveredBags > 0 ? (
            <>
              {' '}• {grn.netDeliveredBags.toLocaleString('en-IN')} Outward •{' '}
              {(grn.closingBags ?? (grn.bags - grn.netDeliveredBags)).toLocaleString('en-IN')} Bal
            </>
          ) : null}
        </span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Bag Type</span>
        <span className={styles.detailValue}>
          <strong style={{ color: 'var(--color-primary-text)' }}>{displayBagType}</strong>
          {displayBagType !== 'Hybrid' && displayBagType !== 'N/A' && grn.smallBags != null && grn.bigBags != null && (grn.smallBags > 0 || grn.bigBags > 0) ? (
            <span className={styles.mergedSubValue}>
              {' '}(S: {grn.smallBags.toLocaleString('en-IN')} • B: {grn.bigBags.toLocaleString('en-IN')})
            </span>
          ) : null}
        </span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Rent Structure</span>
        <span className={styles.detailValue}>{formatRentStructureDisplay(grn)}</span>
      </div>

      {grn.activeNetRent != null && grn.status === 'OPEN' && (
        <div className={styles.detailItem}>
          <span className={styles.detailLabel}>Active Rent (Unbilled)</span>
          <span className={styles.detailValue}>₹{grn.activeNetRent.toLocaleString('en-IN')}</span>
        </div>
      )}

      {agreedRates && (
        <div className={styles.detailItem}>
          <span className={styles.detailLabel}>Agreed Rates</span>
          <span className={styles.detailValue}>{agreedRates}</span>
        </div>
      )}

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Gate Pass (GP) #</span>
        <span className={styles.detailValue}>{grn.gpNumber || 'None'}</span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Storage Mark</span>
        <span className={styles.detailValue}>
          <strong>{grn.storageMark || grn.grnNumber}</strong>
          {mergedStorageMarks.length > 0 && (
            <span className={styles.mergedSubValue}> ({mergedStorageMarks.join(', ')})</span>
          )}
        </span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Party Mark</span>
        <span className={styles.detailValue}>
          <strong>{grn.partyMark || 'None'}</strong>
          {mergedPartyMarks.length > 0 && (
            <span className={styles.mergedSubValue}> ({mergedPartyMarks.join(', ')})</span>
          )}
        </span>
      </div>

      <div className={styles.detailItem}>
        <span className={styles.detailLabel}>Vehicle No.</span>
        <span className={styles.detailValue}>{grn.vehicleNumber || 'None'}</span>
      </div>

      <div className={`${styles.detailItem} ${styles.spanFull}`}>
        <span className={styles.detailLabel}>Operator Remarks</span>
        <span className={styles.detailValue}>{cleanedRemarks || 'None'}</span>
      </div>
    </>
  );
}
