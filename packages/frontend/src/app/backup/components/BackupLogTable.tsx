'use client';

import React from 'react';
import type { BackupLogRecord, BackupStatus } from '@cold-storage/contracts';
import { Select } from '@/components/ui';
import { DataTable } from '@/components/ui/DataTable';
import { EMPTY_MESSAGES, LOADING_LABELS } from '@/components/ui/stateCopy';
import { BACKUP_PAGE_SIZE } from '../hooks/useBackupData';
import { backupLogColumns } from './BackupLogColumns';
import styles from '../page.module.css';

interface BackupLogTableProps {
  logs: BackupLogRecord[];
  totalLogs: number;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  page: number;
  totalPages: number;
  statusFilter: '' | BackupStatus;
  onStatusFilterChange: (status: '' | BackupStatus) => void;
  onPageChange: (newPage: number) => void;
  /** Omitted when backups are unconfigured, which hides the empty-state action. */
  onTriggerBackup?: () => void;
}

export function BackupLogTable({
  logs,
  totalLogs,
  loading,
  error,
  onRetry,
  page,
  totalPages,
  statusFilter,
  onStatusFilterChange,
  onPageChange,
  onTriggerBackup,
}: BackupLogTableProps) {
  return (
    <section className={styles.tableSection}>
      <div className={styles.tableHeader}>
        <div className={styles.tableTitleArea}>
          <h2>Encrypted Backup Log Ledger</h2>
        </div>
        <div className={styles.filterControls}>
          <Select
            id="status-filter"
            aria-label="Filter backups by status"
            className={styles.selectInput}
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value as '' | BackupStatus)}
          >
            <option value="">All Statuses</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="IN_PROGRESS">IN_PROGRESS</option>
            <option value="FAILED">FAILED</option>
            <option value="PRUNED">PRUNED</option>
          </Select>
        </div>
      </div>

      <DataTable
        columns={backupLogColumns}
        rows={logs}
        rowKey={(log) => log.id}
        caption="Encrypted Backup Log Ledger"
        loading={loading}
        loadingLabel={LOADING_LABELS.backupLogs}
        error={error}
        onRetry={onRetry}
        emptyMessage={EMPTY_MESSAGES.backupLogs}
        emptyAction={
          onTriggerBackup
            ? {
                label: 'Trigger Backup Now',
                onClick: onTriggerBackup,
                id: 'empty-trigger-backup-btn',
              }
            : undefined
        }
        pagination={{
          page,
          pageSize: BACKUP_PAGE_SIZE,
          totalPages,
          totalRecords: totalLogs,
          onPageChange,
        }}
      />
    </section>
  );
}
