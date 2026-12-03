'use client';

import React from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui';
import { LOADING_LABELS } from '@/components/ui/stateCopy';
import styles from '../page.module.css';

interface BackupPageHeaderProps {
  refreshing: boolean;
  triggering: boolean;
  backupsConfigured: boolean;
  disabledReason?: string;
  onRefresh: () => void;
  onTriggerBackup: () => void;
}

export function BackupPageHeader({
  refreshing,
  triggering,
  backupsConfigured,
  disabledReason,
  onRefresh,
  onTriggerBackup,
}: BackupPageHeaderProps) {
  return (
    <header className={styles.headerRow}>
      <div className={styles.titleArea}>
        <h1>Database Backups</h1>
      </div>
      <div className={styles.headerActions}>
        <Button
          variant="outline"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh backup data"
          leftIcon={<RefreshCw size={16} className={refreshing ? styles.spinning : ''} />}
        >
          Refresh
        </Button>
        <Button
          id="trigger-backup-button"
          variant="primary"
          onClick={onTriggerBackup}
          disabled={triggering || !backupsConfigured}
          isLoading={triggering}
          title={disabledReason}
          leftIcon={!triggering ? <Play size={16} /> : undefined}
        >
          {triggering ? LOADING_LABELS.encrypting : 'Trigger Manual Backup'}
        </Button>
      </div>
    </header>
  );
}
