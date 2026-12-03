'use client';

import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { Banner, Card, FeedbackStates } from '@/components/ui';
import { ACCESS_MESSAGES, ERROR_TITLES } from '@/components/ui/stateCopy';
import { usePermissions } from '@/hooks/usePermissions';
import { BackupLogTable } from './components/BackupLogTable';
import { BackupPageHeader } from './components/BackupPageHeader';
import { BackupStatusCards } from './components/BackupStatusCards';
import { useBackupData } from './hooks/useBackupData';
import styles from './page.module.css';

export default function BackupPage() {
  const { hasPermission } = usePermissions();
  const canManage = hasPermission('backup:manage');
  const backup = useBackupData(canManage);

  const backupsConfigured = backup.backupStatus?.encryptedArchive.configured ?? false;
  const disabledReason = backupsConfigured
    ? undefined
    : 'Backups are unavailable until they are enabled in System Settings and the server has a BACKUP_ENCRYPTION_KEY.';

  if (!canManage) {
    return (
      <div className={styles.container}>
        <Card className={styles.restrictedRow}>
          <ShieldAlert size={20} color="var(--color-danger)" aria-hidden="true" />
          <div>
            <p className={styles.unauthorizedTitle}>Access Restricted</p>
            <p className={styles.subtitle}>{ACCESS_MESSAGES.backup}</p>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <BackupPageHeader
        refreshing={backup.loadingStatus || backup.loadingLogs}
        triggering={backup.triggering}
        backupsConfigured={backupsConfigured}
        disabledReason={disabledReason}
        onRefresh={() => {
          void backup.fetchStatus();
          void backup.fetchLogs();
        }}
        onTriggerBackup={backup.handleTriggerBackup}
      />

      {backup.actionSuccess && <Banner variant="success" message={backup.actionSuccess} />}
      {backup.actionError && <Banner message={backup.actionError} id="backup-action-error" />}
      {backup.statusError && (
        <FeedbackStates.Error
          title={ERROR_TITLES.default}
          message={backup.statusError}
          onRetry={() => void backup.fetchStatus()}
        />
      )}

      <BackupStatusCards backupStatus={backup.backupStatus} />

      <BackupLogTable
        logs={backup.logs}
        totalLogs={backup.totalLogs}
        loading={backup.loadingLogs}
        error={backup.logsError}
        onRetry={() => void backup.fetchLogs()}
        page={backup.page}
        totalPages={backup.totalPages}
        statusFilter={backup.statusFilter}
        onStatusFilterChange={backup.setStatusFilter}
        onPageChange={backup.setPage}
        onTriggerBackup={backupsConfigured ? backup.handleTriggerBackup : undefined}
      />
    </div>
  );
}
