import { promises as fs } from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { config } from '../config.js';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { BackupLogModel } from '../database/models/backup-log.model.js';
import { FacilityModel } from '../database/models/facility.model.js';
import { SystemSettingsModel } from '../database/models/system-settings.model.js';
import { UserModel } from '../database/models/user.model.js';
import {
  seedAuditBackupMasterData,
  seedAuditBackupTokens,
} from './helpers/audit-backup-fixtures.js';
import { createAuthSeeder } from './helpers/auth-fixtures.js';

const app = createApp();

describe('P10 Audit & Backup Routes, Security & RBAC Integration Tests', () => {
  const facilityA = 'fac-audit-a';
  const facilityB = 'fac-audit-b';
  const validHexKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  let superAdminToken: string;
  let adminToken: string;
  let operatorToken: string;
  let readOnlyToken: string;
  let mustChangePasswordToken: string;

  const seed = createAuthSeeder(config.jwtSecret);

  beforeAll(async () => {
    // config is the environment SSOT and snapshots process.env at import time.
    config.backupEncryptionKey = validHexKey;
    await connectToDatabase();
  });

  afterAll(async () => {
    try {
      const storageDir = path.resolve(process.cwd(), 'storage');
      await fs.rm(storageDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    await disconnectDatabase();
  });

  beforeEach(async () => {
    await mongoose.connection.collection('auditlogs').deleteMany({});
    await BackupLogModel.deleteMany({});
    await SystemSettingsModel.deleteMany({});
    await FacilityModel.deleteMany({});
    await UserModel.deleteMany({});

    await seedAuditBackupMasterData(facilityA, facilityB);
    const tokens = await seedAuditBackupTokens(seed, facilityA);
    superAdminToken = tokens.superAdminToken;
    adminToken = tokens.adminToken;
    operatorToken = tokens.operatorToken;
    readOnlyToken = tokens.readOnlyToken;
    mustChangePasswordToken = tokens.mustChangePasswordToken;
  });

  it('1. returns 401 when unauthenticated on GET /api/audit-logs', async () => {
    const res = await request(app).get('/api/audit-logs');
    expect(res.status).toBe(401);
  });

  it('2. returns 401 when unauthenticated on POST /api/backups/trigger', async () => {
    const res = await request(app).post('/api/backups/trigger').send({});
    expect(res.status).toBe(401);
  });

  it('3. returns 403 when mustChangePassword = true on audit and backup routes', async () => {
    const auditRes = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${mustChangePasswordToken}`);
    expect(auditRes.status).toBe(403);
    expect(auditRes.body.error).toMatch(/password change/i);

    const backupRes = await request(app)
      .post('/api/backups/trigger')
      .set('Authorization', `Bearer ${mustChangePasswordToken}`)
      .send({});
    expect(backupRes.status).toBe(403);
    expect(backupRes.body.error).toMatch(/password change/i);
  });

  it('4. returns 403 when OPERATOR attempts GET /api/audit-logs (lacks audit:view)', async () => {
    const res = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/lacks permission 'audit:view'/);
  });

  it('5. returns 403 when READ_ONLY attempts GET /api/audit-logs', async () => {
    const res = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${readOnlyToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/lacks permission 'audit:view'/);
  });

  it('6. returns 403 when ADMIN attempts POST /api/backups/trigger (lacks backup:manage)', async () => {
    const res = await request(app)
      .post('/api/backups/trigger')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/lacks permission 'backup:manage'/);
  });

  it('7. returns 403 when ADMIN attempts to query audit logs for an unassigned facility', async () => {
    const res = await request(app)
      .get(`/api/audit-logs?facilityId=${facilityB}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/not authorized to access facility/);
  });

  it('8. returns 200 with audit logs for ADMIN querying their assigned facility', async () => {
    const res = await request(app)
      .get(`/api/audit-logs?facilityId=${facilityA}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.logs).toHaveLength(1);
    expect(res.body.logs[0].facilityId).toBe(facilityA);
    expect(res.body.totalCount).toBe(1);
  });

  it('9. returns 200 with global audit logs for SUPER_ADMIN', async () => {
    const res = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.logs).toHaveLength(3);
    expect(res.body.totalCount).toBe(3);
  });

  it('10. returns 201 and triggers backup when called by SUPER_ADMIN on POST /api/backups/trigger', async () => {
    const res = await request(app)
      .post('/api/backups/trigger')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ backupType: 'MANUAL' });
    expect(res.status).toBe(201);
    expect(res.body.message).toBe('Backup completed successfully');
    expect(res.body.backupLog).toBeDefined();
    expect(res.body.backupLog.status).toBe('COMPLETED');
    expect(res.body.backupLog.backupType).toBe('MANUAL');
    expect(res.body.filename).toMatch(/^backup_.*\.enc$/);
  });

  it('11. returns 200 with backup history list on GET /api/backups for SUPER_ADMIN', async () => {
    // Seed a backup record
    await BackupLogModel.create({
      id: 'bak-test-1',
      backupType: 'MANUAL',
      status: 'COMPLETED',
      sizeBytes: 1024,
      checksum: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      storageLocation: 'backups/test.enc',
      retentionExpiresAt: new Date(Date.now() + 30 * 86400000),
      triggeredBy: 'usr-sa',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const res = await request(app)
      .get('/api/backups')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].id).toBe('bak-test-1');
  });

  it('12. returns 200 with backup status configuration projection on GET /api/backups/status', async () => {
    const res = await request(app)
      .get('/api/backups/status')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    const archive = res.body.encryptedArchive;
    expect(archive).toBeDefined();
    expect(archive.enabled).toBe(true);
    expect(archive.retentionDays).toBe(30);
    // The projection reports only what this backend implements. There is no platform-managed
    // backup integration, so no such field is emitted.
    expect(res.body).not.toHaveProperty('atlasManagedBackup');
    expect(archive.totalCompletedBackups).toBeGreaterThanOrEqual(0);
  });

  it('13. reports backups as not configured when the encryption key is absent', async () => {
    const originalKey = config.backupEncryptionKey;
    config.backupEncryptionKey = undefined;
    try {
      const res = await request(app)
        .get('/api/backups/status')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.encryptedArchive.keyConfigured).toBe(false);
      expect(res.body.encryptedArchive.configured).toBe(false);

      // The trigger must refuse with a configuration code, not an opaque server error.
      const trigger = await request(app)
        .post('/api/backups/trigger')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ backupType: 'MANUAL' });
      expect(trigger.status).toBe(503);
      expect(trigger.body.code).toBe('BACKUP_KEY_INVALID');
    } finally {
      config.backupEncryptionKey = originalKey;
    }
  });

  it('14. download and inspect reject invalid backupId with 400 and missing archive with 404', async () => {
    for (const op of ['download', 'inspect']) {
      const invalid = await request(app)
        .get(`/api/backups/bad%20id/${op}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toBe('Invalid backup ID format');

      const missing = await request(app)
        .get(`/api/backups/nonexistent-bak-123/${op}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(missing.status).toBe(404);
      expect(missing.body.error).toBe('Backup archive not found');
    }
  });

  it('15. backup middleware blocks OPERATOR on /backups/* without blocking downstream /api routers', async () => {
    const restoreRes = await request(app).post('/api/backups/restore').set('Authorization', `Bearer ${operatorToken}`).send({});
    expect(restoreRes.status).toBe(403);
    expect(restoreRes.body.error).toMatch(/lacks permission 'backup:manage'/);

    const rentRes = await request(app).get(`/api/facilities/${facilityA}/rent/summaries`).set('Authorization', `Bearer ${operatorToken}`);
    expect(rentRes.status).toBe(200);
  });
});
