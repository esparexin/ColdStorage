'use client';

import { useCallback, useEffect, useState } from 'react';
import type { BackupLogRecord, BackupStatus, BackupStatusResponse } from '@cold-storage/contracts';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestApiJson } from '@/lib/api-response';

export const BACKUP_PAGE_SIZE = 15;

function buildBackupLogsUrl(page: number, limit: number, statusFilter: '' | BackupStatus): string {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (statusFilter) params.set('status', statusFilter);
  return `/api/backups?${params.toString()}`;
}

export function useBackupData(canManage: boolean) {
  const [backupStatus, setBackupStatus] = useState<BackupStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [logs, setLogs] = useState<BackupLogRecord[]>([]);
  const [totalLogs, setTotalLogs] = useState(0);
  const [page, setPage] = useState(1);
  const limit = BACKUP_PAGE_SIZE;
  const [statusFilter, setStatusFilterRaw] = useState<'' | BackupStatus>('');
  const [loadingLogs, setLoadingLogs] = useState(true);

  const [triggering, setTriggering] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  // One guard PER CONCURRENT REQUEST, not one shared guard.
  //
  // useRequestGuard increments a single counter and reports `thisId ===
  // latestId.current`, so the LAST caller wins and every earlier caller is
  // permanently invalidated. The effect below fires fetchStatus() and
  // fetchLogs() in the same tick, so status took id N and logs took id N+1:
  // status resolved to `N === N+1`, which is false, so setBackupStatus and
  // setLoadingStatus never ran. The backup page rendered "NOT CONFIGURED"
  // forever and the Refresh button stayed disabled.
  //
  // A guard means "has a NEWER request of MY KIND superseded this one", so each
  // request sequence needs its own.
  const beginStatusRequest = useRequestGuard();
  const beginLogsRequest = useRequestGuard();

  // A narrower filter can leave the current page number past the end.
  const setStatusFilter = useCallback((status: '' | BackupStatus) => {
    setStatusFilterRaw(status);
    setPage(1);
  }, []);

  const fetchStatus = useCallback(async () => {
    if (!canManage) return;
    setLoadingStatus(true);
    setStatusError(null);
    const isCurrent = beginStatusRequest();
    try {
      const data = await requestApiJson<BackupStatusResponse>('/api/backups/status');
      if (!isCurrent()) return;
      setBackupStatus(data);
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setStatusError(err instanceof Error ? err.message : 'Failed to load backup status');
    } finally {
      if (isCurrent()) setLoadingStatus(false);
    }
  }, [beginStatusRequest, canManage]);

  const fetchLogs = useCallback(async () => {
    if (!canManage) return;
    setLoadingLogs(true);
    setLogsError(null);
    const isCurrent = beginLogsRequest();
    try {
      const data = await requestApiJson<{
        items: BackupLogRecord[];
        total: number;
        page: number;
        limit: number;
      }>(buildBackupLogsUrl(page, limit, statusFilter));
      if (!isCurrent()) return;
      setLogs(data.items || []);
      setTotalLogs(data.total || 0);
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setLogsError(err instanceof Error ? err.message : 'Failed to load backup logs');
      setLogs([]);
      setTotalLogs(0);
    } finally {
      if (isCurrent()) setLoadingLogs(false);
    }
  }, [beginLogsRequest, canManage, page, limit, statusFilter]);

  useEffect(() => {
    if (canManage) {
      void fetchStatus();
      void fetchLogs();
    }
  }, [canManage, fetchStatus, fetchLogs]);

  const handleTriggerBackup = async () => {
    if (triggering) return;
    setTriggering(true);
    setActionSuccess(null);
    setActionError(null);

    try {
      const data = await requestApiJson<{ message?: string; filename?: string }>(
        '/api/backups/trigger',
        { method: 'POST', jsonBody: { backupType: 'MANUAL' } },
      );
      setActionSuccess(data.message || `Encrypted backup completed: ${data.filename || ''}`);
      void fetchStatus();
      void fetchLogs();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Backup execution failed');
    } finally {
      setTriggering(false);
    }
  };

  const totalPages = Math.ceil(totalLogs / limit);

  return {
    backupStatus,
    loadingStatus,
    statusError,
    logsError,
    logs,
    totalLogs,
    page,
    setPage,
    limit,
    statusFilter,
    setStatusFilter,
    loadingLogs,
    triggering,
    actionSuccess,
    actionError,
    totalPages,
    fetchStatus,
    fetchLogs,
    handleTriggerBackup,
  };
}
