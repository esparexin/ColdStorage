import React from 'react';
import type { GrnMovementHistory } from '@cold-storage/contracts';
import type { DataTableColumn } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import type { ParsedMovementRow } from '../utils/grnMovementView.helper';
import styles from '../page.module.css';

export type MovementEntry = GrnMovementHistory['entries'][number];

export interface MovementTableRow {
  entry: MovementEntry;
  parsed: ParsedMovementRow;
}

const BADGE_CLASS_MAP: Record<ParsedMovementRow['badgeType'], string> = {
  inward: styles.typeInward,
  mergeIn: styles.typeMergeIn,
  mergeOut: styles.typeOutward,
  transfer: styles.typeTransfer,
  outward: styles.typeOutward,
};

export const MOVEMENT_COLUMNS: DataTableColumn<MovementTableRow>[] = [
  {
    key: 'date',
    header: 'Date',
    render: ({ entry }) =>
      formatDisplayDate(entry.date, { monthFormat: '2-digit', yearFormat: '2-digit' }),
  },
  {
    key: 'type',
    header: 'Type',
    render: ({ parsed }) => (
      <span className={`${styles.typeTag} ${BADGE_CLASS_MAP[parsed.badgeType]}`}>
        {parsed.typeLabel}
      </span>
    ),
  },
  {
    key: 'refNumber',
    header: 'GP / Ref #',
    render: ({ parsed }) => <span className={styles.refCell}>{parsed.refNumber}</span>,
  },
  {
    key: 'small',
    header: 'Small',
    align: 'right',
    render: ({ parsed }) => <span className={styles.numCell}>{parsed.smallDisplay}</span>,
  },
  {
    key: 'big',
    header: 'Big',
    align: 'right',
    render: ({ parsed }) => <span className={styles.numCell}>{parsed.bigDisplay}</span>,
  },
  {
    key: 'hybrid',
    header: 'Hybrid',
    align: 'right',
    render: ({ parsed }) => <span className={styles.numCell}>{parsed.hybridDisplay}</span>,
  },
  {
    key: 'total',
    header: 'Total',
    align: 'right',
    render: ({ parsed }) => (
      <span className={`${styles.numCell} ${parsed.isReceived ? styles.receivedNum : ''}`}>
        {parsed.totalDisplay}
      </span>
    ),
  },
  {
    key: 'balance',
    header: 'Balance',
    align: 'right',
    render: ({ entry }) => (
      <span className={`${styles.numCell} ${styles.closingNum}`}>
        {entry.closingBags.toLocaleString('en-IN')}
        {entry.closingBags === 0 && <span className={styles.closedTag}>CLOSED</span>}
      </span>
    ),
  },
  {
    key: 'notes',
    header: 'Notes',
    render: ({ parsed }) => (
      <span className={styles.notesCell} title={parsed.notes !== '—' ? parsed.notes : undefined}>
        {parsed.notes}
      </span>
    ),
  },
];
