import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { encryptBackupPayload } from '../modules/backup/backup-crypto.js';
import { buildFacilityGrnManifest } from '../scripts/reset-facility-grns.helper.js';
import { executeFacilityGrnReset } from '../scripts/reset-facility-grns.js';
import type { DbHandle } from '../scripts/reset-grn-cascade.helper.js';

const TEST_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_URI = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/cold_storage_test';

describe('reset-facility-grns guarded Scope A reset', () => {
  let tmpDir: string;

  beforeAll(async () => {
    await connectToDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-reset-fac-'));
  });

  async function clearTestCollections() {
    const db = mongoose.connection.db!;
    for (const col of [
      'facilities', 'customers', 'commodities', 'commodityrates', 'users', 'roles', 'systemsettings',
      'assets', 'groups', 'counters', 'backuplogs', 'auditlogs',
      'grns', 'inventorytransactions', 'deliverychallans', 'internalmovements', 'rentpayments', 'rentextensions',
    ]) {
      await db.collection(col).deleteMany({});
    }
  }

  afterAll(async () => {
    await clearTestCollections();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await disconnectDatabase();
  });

  beforeEach(async () => {
    await clearTestCollections();
  });

  async function seedTwoFacilitiesAndBackup() {
    const db = mongoose.connection.db! as unknown as DbHandle;
    await db.collection('facilities').insertMany([
      { id: 'fac-a', code: 'FA', name: 'Facility A', isActive: true },
      { id: 'fac-b', code: 'FB', name: 'Facility B', isActive: true },
    ]);
    await db.collection('customers').insertOne({ id: 'cust-1', name: 'Balaji', facilityIds: ['fac-a', 'fac-b'], isActive: true });
    await db.collection('counters').insertOne({ facilityId: 'fac-a', counterType: 'CHALLAN', financialYear: '26-27', lastSequence: 36 });
    await db.collection('grns').insertMany([
      { id: 'grn-a1', facilityId: 'fac-a', grnNumber: '4000', inwardReceiptNumber: 'RCPT-26-27-4000', bags: 10, rentAmount: 500, status: 'OPEN' },
      { id: 'grn-b1', facilityId: 'fac-b', grnNumber: '0001', inwardReceiptNumber: 'RCPT-26-27-0001', bags: 5, rentAmount: 200, status: 'OPEN' },
    ]);
    await db.collection('inventorytransactions').insertMany([
      { id: 'tx-a1', facilityId: 'fac-a', grnId: 'grn-a1', transactionType: 'INWARD_PUTAWAY', referenceType: 'PUT_AWAY', referenceId: 'grn-a1', smallQuantity: 0, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: 10 },
      { id: 'tx-a1-mov', facilityId: 'fac-a', grnId: 'grn-a1', transactionType: 'OUTWARD_DELIVERY', referenceType: 'DELIVERY', referenceId: 'mov-a1-grn-a1', smallQuantity: 0, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: 1 },
      { id: 'tx-b1', facilityId: 'fac-b', grnId: 'grn-b1', transactionType: 'INWARD_PUTAWAY', referenceType: 'PUT_AWAY', referenceId: 'grn-b1', smallQuantity: 0, bigQuantity: 0, hybridQuantity: 0, unclassifiedQuantity: 5 },
    ]);
    await db.collection('deliverychallans').insertOne({
      id: 'del-a1', facilityId: 'fac-a', grnId: 'grn-a1', challanNumber: 'CHL-0001', smallBags: 1, bigBags: 0, rentCharge: 100, status: 'ISSUED',
    });
    await db.collection('internalmovements').insertOne({
      id: 'mov-a1', facilityId: 'fac-a', movementType: 'REPACK', targetGrnId: 'grn-a1', sourceGrnIds: ['grn-a1'],
    });
    await db.collection('rentpayments').insertOne({
      id: 'pay-a1', facilityId: 'fac-a', grnId: 'grn-a1', deliveryId: 'del-a1', receiptNumber: 'RRCPT-0001', amountPaid: 100,
    });
    await db.collection('rentextensions').insertOne({
      id: 'ext-a1', facilityId: 'fac-a', grnId: 'grn-a1', seasonYear: 2026, period: 'SEASON', finalAmount: 50,
    });

    const archivePayload = JSON.stringify({
      metadata: { format: 'COLD_STORAGE_BACKUP', version: '1.0', createdAt: new Date().toISOString() },
      entities: {
        grns: await db.collection('grns').find({}).toArray(),
        inventoryTransactions: await db.collection('inventorytransactions').find({}).toArray(),
        deliveryChallans: await db.collection('deliverychallans').find({}).toArray(),
        internalMovements: await db.collection('internalmovements').find({}).toArray(),
        rentPayments: await db.collection('rentpayments').find({}).toArray(),
        rentExtensions: await db.collection('rentextensions').find({}).toArray(),
      },
    });
    const { finalArchive, checksum } = encryptBackupPayload(Buffer.from(archivePayload), Buffer.from(TEST_KEY, 'hex'));
    const backupId = `bkp_${randomBytes(4).toString('hex')}`;
    const backupFile = path.join(tmpDir, `${backupId}.enc`);
    fs.writeFileSync(backupFile, finalArchive);
    await db.collection('backuplogs').insertOne({
      id: backupId, status: 'COMPLETED', checksum, storageLocation: backupFile, sizeBytes: finalArchive.length,
    });
    const manifest = await buildFacilityGrnManifest(db, 'fac-a');
    return { db, backupId, backupFile, manifest };
  }

  it('defaults to dry-run and atomically resets only target facility on apply while preserving counters & facility B', async () => {
    const { db, backupId, manifest } = await seedTwoFacilitiesAndBackup();
    const dry = await executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: false, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    });
    expect(dry.mode).toBe('DRY_RUN');
    expect(await db.collection('grns').countDocuments({ facilityId: 'fac-a' })).toBe(1);

    const applied = await executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    });
    expect(applied.mode).toBe('APPLIED');
    expect(applied.deletedCounts).toEqual({
      inventorytransactions: 2, rentpayments: 1, rentextensions: 1, deliverychallans: 1, internalmovements: 1, grns: 1,
    });
    expect(await db.collection('grns').countDocuments({ facilityId: 'fac-a' })).toBe(0);
    expect(await db.collection('grns').countDocuments({ facilityId: 'fac-b' })).toBe(1);
    expect(await db.collection('counters').findOne({ facilityId: 'fac-a' })).toMatchObject({ lastSequence: 36 });
    expect(await db.collection('auditlogs').countDocuments({ eventType: 'GRN_DELETED', facilityId: 'fac-a' })).toBe(1);
  });

  it('rejects wrong facility, production/Atlas URIs, missing/tampered backup, and manifest tampering', async () => {
    const { backupId, backupFile, manifest } = await seedTwoFacilitiesAndBackup();
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-wrong', backupId, manifest, apply: false, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/MANIFEST_FACILITY_MISMATCH/);

    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: true, targetUri: 'mongodb://127.0.0.1:27017/cold_storage', overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/FATAL SAFETY VIOLATION/);

    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId: 'bkp-missing', manifest, apply: false, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/BACKUP_NOT_FOUND/);

    const badManifest = { ...manifest, expectedCounts: { ...manifest.expectedCounts, grns: 99 } };
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest: badManifest, apply: false, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/BACKUP_SCOPE_INCOMPLETE/);

    const liveDbConn = Object.create(mongoose.connection, {
      db: {
        value: {
          databaseName: 'cold_storage',
          collection: mongoose.connection.db!.collection.bind(mongoose.connection.db),
        },
      },
    }) as mongoose.Connection;
    await expect(executeFacilityGrnReset(liveDbConn, {
      facilityId: 'fac-a', backupId, manifest, apply: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/PRODUCTION_EXECUTION_DISABLED/);

    fs.writeFileSync(backupFile, Buffer.from('tampered'));
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: false, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/ARCHIVE_CORRUPTED/);

    // Same-count backup with wrong ID (missing manifest ID in archive)
    const swappedArchive = encryptBackupPayload(Buffer.from(JSON.stringify({
      metadata: { format: 'COLD_STORAGE_BACKUP', version: '1.0', createdAt: new Date().toISOString() },
      entities: {
        grns: [{ id: 'grn-other', facilityId: 'fac-a' }],
        inventoryTransactions: manifest.collections.inventorytransactions.map((e) => ({ id: e.id, facilityId: 'fac-a' })),
        deliveryChallans: manifest.collections.deliverychallans.map((e) => ({ id: e.id, facilityId: 'fac-a' })),
        internalMovements: manifest.collections.internalmovements.map((e) => ({ id: e.id, facilityId: 'fac-a' })),
        rentPayments: manifest.collections.rentpayments.map((e) => ({ id: e.id, facilityId: 'fac-a' })),
        rentExtensions: manifest.collections.rentextensions.map((e) => ({ id: e.id, facilityId: 'fac-a' })),
      },
    })), Buffer.from(TEST_KEY, 'hex'));
    const swappedFile = path.join(tmpDir, 'bkp_swapped.enc');
    fs.writeFileSync(swappedFile, swappedArchive.finalArchive);
    await mongoose.connection.db!.collection('backuplogs').insertOne({
      id: 'bkp-swapped', status: 'COMPLETED', checksum: swappedArchive.checksum, storageLocation: swappedFile, sizeBytes: swappedArchive.finalArchive.length,
    });
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId: 'bkp-swapped', manifest, apply: false, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/BACKUP_MISSING_MANIFEST_ID/);

    // Verify --allow-live unlocks the live DB guard when explicitly enabled
    await clearTestCollections();
    const freshSeed = await seedTwoFacilitiesAndBackup();
    const unlocked = await executeFacilityGrnReset(liveDbConn, {
      facilityId: 'fac-a', backupId: freshSeed.backupId, manifest: freshSeed.manifest, apply: true, allowLive: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    });
    expect(unlocked.mode).toBe('APPLIED');
    expect(unlocked.database).toBe('cold_storage');
  });

  it('rejects count drift, same-count content drift, cross-facility refs, and rolls back on transaction error', async () => {
    const { db, backupId, manifest } = await seedTwoFacilitiesAndBackup();

    // Same-count content drift
    await db.collection('grns').updateOne({ id: 'grn-a1' }, { $set: { rentAmount: 999 } });
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/CONTENT_DRIFT/);
    await db.collection('grns').updateOne({ id: 'grn-a1' }, { $set: { rentAmount: 500 } });

    // Cross-facility reference
    await db.collection('rentpayments').insertOne({
      id: 'pay-cross', facilityId: 'fac-b', grnId: 'grn-a1', deliveryId: 'del-a1', receiptNumber: 'RRCPT-CROSS', amountPaid: 10,
    });
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/CROSS_FACILITY_REFERENCE/);
    await db.collection('rentpayments').deleteOne({ id: 'pay-cross' });

    // Count drift
    await db.collection('grns').insertOne({ id: 'grn-extra', facilityId: 'fac-a', grnNumber: '4001', inwardReceiptNumber: 'RCPT-26-27-4001', bags: 1, status: 'OPEN' });
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/COUNT_DRIFT/);
    await db.collection('grns').deleteOne({ id: 'grn-extra' });

    // Incomplete dependency closure (same count, payment referencing missing GRN inside facility)
    await db.collection('rentpayments').updateOne({ id: 'pay-a1' }, { $set: { grnId: 'grn-missing' } });
    const unclosedManifest = await buildFacilityGrnManifest(db, 'fac-a');
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest: unclosedManifest, apply: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
    })).rejects.toThrow(/INCOMPLETE_CLOSURE/);
    await db.collection('rentpayments').updateOne({ id: 'pay-a1' }, { $set: { grnId: 'grn-a1' } });

    // Mid-transaction failure rolls back all deletes
    await expect(executeFacilityGrnReset(mongoose.connection, {
      facilityId: 'fac-a', backupId, manifest, apply: true, targetUri: TEST_URI, overrideBackupKey: TEST_KEY,
      afterDeleteHook: async () => { throw new Error('SIMULATED_TX_FAILURE'); },
    })).rejects.toThrow(/SIMULATED_TX_FAILURE/);
    expect(await db.collection('grns').countDocuments({ facilityId: 'fac-a' })).toBe(1);
    expect(await db.collection('rentpayments').countDocuments({ facilityId: 'fac-a' })).toBe(1);
  });
});
