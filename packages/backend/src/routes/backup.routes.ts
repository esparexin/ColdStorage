import type { Request, Response } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import { backupQuerySchema, backupRestoreSchema, backupTriggerSchema } from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { mutationsRateLimiter } from '../middleware/rate-limiter.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import { inspectBackup, readBackupArchive, restoreBackup } from '../modules/backup/backup-restore.service.js';
import { backupService } from '../modules/backup/backup.service.js';
import { sendInternalError } from '../utils/http-error.js';

export const backupRouter = asyncRouter();

backupRouter.use('/backups', authenticate, requirePasswordChanged, requirePermission('backup:manage'));

function parseBackupId(req: Request, res: Response): string | null {
  const backupId = req.params['id'] as string;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(backupId)) {
    res.status(400).json({ error: 'Invalid backup ID format' });
    return null;
  }
  return backupId;
}

function handleArchiveLookupError(res: Response, err: unknown, context: string): void {
  const message = err instanceof Error ? err.message : '';
  if (message.includes('BACKUP_NOT_FOUND')) {
    res.status(404).json({ error: 'Backup archive not found' });
    return;
  }
  sendInternalError(res, err, context);
}

backupRouter.post('/backups/trigger', mutationsRateLimiter, async (req: Request, res: Response): Promise<void> => {
  const parseResult = backupTriggerSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }
  try {
    const result = await backupService.triggerManualBackup(req.user!.userId);
    res.status(201).json({
      message: 'Backup completed successfully',
      backupLog: result.backupLog,
      filename: result.filename,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Backup execution failed';
    if (message.includes('BACKUP_ALREADY_IN_PROGRESS')) {
      res.status(409).json({ error: 'Backup is already in progress' });
      return;
    }
    if (message.includes('BACKUP_DISABLED')) {
      res.status(503).json({ error: 'Encrypted backup is disabled in system settings', code: 'BACKUP_DISABLED' });
      return;
    }
    if (message.includes('BACKUP_KEY_INVALID')) {
      res.status(503).json({
        error: 'BACKUP_ENCRYPTION_KEY is not configured on the server; it must be a 64-character hexadecimal string',
        code: 'BACKUP_KEY_INVALID',
      });
      return;
    }
    sendInternalError(res, err, 'Backup operation failed');
  }
});

backupRouter.get('/backups', async (req: Request, res: Response): Promise<void> => {
  const parseResult = backupQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }
  try {
    res.status(200).json(await backupService.queryBackupHistory(parseResult.data));
  } catch (err: unknown) {
    sendInternalError(res, err, 'Failed to load backup history');
  }
});

backupRouter.get('/backups/status', async (_req: Request, res: Response): Promise<void> => {
  try {
    res.status(200).json(await backupService.getBackupStatus());
  } catch (err: unknown) {
    sendInternalError(res, err, 'Failed to load backup status');
  }
});

backupRouter.get('/backups/:id/download', async (req: Request, res: Response): Promise<void> => {
  const backupId = parseBackupId(req, res);
  if (!backupId) return;
  try {
    const { buffer } = await readBackupArchive(backupId);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(backupId)}.enc"`);
    res.status(200).send(buffer);
  } catch (err: unknown) {
    handleArchiveLookupError(res, err, 'Backup download failed');
  }
});

backupRouter.get('/backups/:id/inspect', async (req: Request, res: Response): Promise<void> => {
  const backupId = parseBackupId(req, res);
  if (!backupId) return;
  try {
    res.status(200).json(await inspectBackup(backupId));
  } catch (err: unknown) {
    handleArchiveLookupError(res, err, 'Backup inspection failed');
  }
});

backupRouter.post('/backups/restore', mutationsRateLimiter, async (req: Request, res: Response): Promise<void> => {
  const parseResult = backupRestoreSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }
  try {
    const result = await restoreBackup(req.user!.userId, parseResult.data);
    res.status(200).json({ message: result.dryRun ? 'Restore dry-run complete' : 'Restore complete', result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('BACKUP_NOT_FOUND')) {
      res.status(404).json({ error: 'Backup archive not found' });
      return;
    }
    if (message.includes('RESTORE_CONFIRM_MISMATCH')) {
      res.status(400).json({ error: message });
      return;
    }
    if (message.includes('RESTORE_LIVE_BLOCKED') || message.includes('RESTORE_TARGET_MISMATCH')) {
      res.status(403).json({ error: message });
      return;
    }
    sendInternalError(res, err, 'Backup restore failed');
  }
});
