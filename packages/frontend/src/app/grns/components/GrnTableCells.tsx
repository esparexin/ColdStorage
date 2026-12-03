'use client';

import React from 'react';
import { formatDisplayBagType, type Grn } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { getLoanStatusDisplay } from '@/lib/loanStatusFormat';
import { parseMergedSourceGrns } from '@/app/deliveries/hooks/eligibleGrn.helper';
import styles from './GrnTable.module.css';

export function GrnNumberCell({ row }: { row: Grn }) {
  const isMergedSource = Boolean(row.mergedIntoGrnNumber || row.mergedIntoGrnId);
  const isMergedTarget = Boolean(row.remarks && row.remarks.includes('[MERGE RECEIVED'));
  const mergedSources = isMergedTarget ? parseMergedSourceGrns(row.remarks) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span className={styles.grnLink}>{row.grnNumber}</span>
      {isMergedSource && row.mergedIntoGrnNumber && (
        <span className={styles.mergedReference} style={{ color: 'var(--color-primary-text)' }}>
          Merged into #{row.mergedIntoGrnNumber}
        </span>
      )}
      {isMergedTarget && (
        <span className={styles.mergedReference}>
          Merged Consignment{mergedSources ? ` (${mergedSources})` : ''}
        </span>
      )}
    </div>
  );
}

export function GrnBagsCell({ row }: { row: Grn }) {
  const displayType = formatDisplayBagType(row);
  const isSb = displayType === 'Small & Big';

  return (
    <div className={styles.bagsCell}>
      <span className={styles.inwardLink}>{row.bags.toLocaleString('en-IN')} bags</span>
      {displayType === 'Hybrid' && (
        <span className={styles.bagTypeSub}>Hybrid</span>
      )}
      {isSb && row.smallBags != null && row.bigBags != null && (
        <span className={styles.bagTypeSub}>
          S: {row.smallBags.toLocaleString('en-IN')} • B: {row.bigBags.toLocaleString('en-IN')}
        </span>
      )}
      {(displayType === 'Small' || displayType === 'Big') && (
        <span className={styles.bagTypeSub}>{displayType}</span>
      )}
      {(displayType === 'Unconfirmed' || displayType === 'N/A') && (
        <span className={styles.bagTypeSub}>N/A</span>
      )}
      {row.netDeliveredBags != null && row.netDeliveredBags > 0 && (
        <span className={styles.deliveredSub}>
          Out: {row.netDeliveredBags.toLocaleString('en-IN')}
        </span>
      )}
    </div>
  );
}

export function GrnBalanceCell({ row }: { row: Grn }) {
  const closing = row.closingBags ?? 0;
  return (
    <span
      className={styles.balanceCell}
      style={{
        color: closing === 0 ? 'var(--color-text-muted)' : 'var(--color-text-primary)',
      }}
    >
      {closing.toLocaleString('en-IN')} bags
    </span>
  );
}

export function GrnLoanStatusCell({ row }: { row: Grn }) {
  const { badgeLabel, variant } = getLoanStatusDisplay(row.loanStatus);
  return badgeLabel === '—' ? (
    <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }}>—</span>
  ) : (
    <Badge variant={variant}>{badgeLabel}</Badge>
  );
}
