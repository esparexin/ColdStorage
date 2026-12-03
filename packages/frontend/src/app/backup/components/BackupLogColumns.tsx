'use client';

import React from 'react';
import type { BackupLogRecord, BackupStatus } from '@cold-storage/contracts';
import { Badge, type BadgeVariant, type DataTableColumn } from '@/components/ui';
import { formatBytes, formatDate } from '../utils';
import styles from '../page.module.css';

const STATUS_BADGE_VARIANT: Record<BackupStatus, BadgeVariant> = {
  COMPLETED: 'success',
  FAILED: 'danger',
  IN_PROGRESS: 'warning',
  PRUNED: 'neutral',
};

export function getBackupStatusBadgeVariant(status: BackupStatus): BadgeVariant {
  return STATUS_BADGE_VARIANT[status] ?? 'neutral';
}

export const backupLogColumns: DataTableColumn<BackupLogRecord>[] = [
  {
    key: 'createdAt',
    header: 'Created At',
    sortable: true,
    sortType: 'date',
    sortAccessor: (log) => log.createdAt,
    render: (log) => formatDate(log.createdAt),
  },
  {
    key: 'status',
    header: 'Status',
    sortable: true,
    sortType: 'text',
    sortAccessor: (log) => log.status,
    render: (log) => (
      <div>
        <Badge variant={getBackupStatusBadgeVariant(log.status)}>{log.status}</Badge>
        {log.errorMessage && (
          <div
            style={{
              color: 'var(--color-danger)',
              fontSize: 'var(--text-xs)',
              marginTop: 4,
            }}
          >
            {log.errorMessage}
          </div>
        )}
      </div>
    ),
  },
  {
    key: 'backupType',
    header: 'Type',
    sortable: true,
    sortType: 'text',
    sortAccessor: (log) => log.backupType,
    render: (log) => log.backupType,
  },
  {
    key: 'sizeBytes',
    header: 'File Size',
    sortable: true,
    sortType: 'number',
    sortAccessor: (log) => log.sizeBytes,
    render: (log) => formatBytes(log.sizeBytes),
  },
  {
    key: 'checksum',
    header: 'Checksum (SHA-256)',
    render: (log) =>
      log.checksum ? (
        <span className={styles.codeText} title={log.checksum}>
          {log.checksum.slice(0, 16)}…
        </span>
      ) : (
        '—'
      ),
  },
  {
    key: 'storageLocation',
    header: 'Archive File',
    // The stored value is an absolute path on the backend host. Only the file name is
    // meaningful to an operator, and the full path should not be exposed to the browser.
    render: (log) => (
      <span className={styles.codeText}>{log.storageLocation.split('/').pop()}</span>
    ),
  },
  {
    key: 'retentionExpiresAt',
    header: 'Retention Expiry',
    render: (log) => formatDate(log.retentionExpiresAt),
  },
  {
    key: 'triggeredBy',
    header: 'Triggered By',
    render: (log) => <span className={styles.codeText}>{log.triggeredBy}</span>,
  },
];
