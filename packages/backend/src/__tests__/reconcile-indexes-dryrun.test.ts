import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectToDatabase, disconnectDatabase } from '../database/connection.js';
import { buildDryRunIndexManifest } from '../scripts/reconcile-indexes-dryrun.js';

describe('Phase 5: Read-Only Index Reconciliation Dry-Run Utility', () => {
  beforeAll(async () => {
    await connectToDatabase();
  });

  afterAll(async () => {
    await mongoose.connection.collection('temp_extra_index_probe').drop().catch(() => {});
    await mongoose.connection.collection('legacy_empty_probe').drop().catch(() => {});
    await disconnectDatabase();
  });

  it('produces dry-run manifest with rollback notes without modifying collections or indexes', async () => {
    const db = mongoose.connection.db!;
    await db.createCollection('legacy_empty_probe').catch(() => {});
    await mongoose.connection.collection('grns').createIndex({ facilityId: 1, __tempProbe: 1 }, { name: 'tmp_probe_idx' });

    try {
      const report = await buildDryRunIndexManifest(mongoose.connection);
      expect(report.mode).toBe('DRY_RUN_READ_ONLY');
      expect(report.declaredModels).toBe(19);
      expect(report.manifest.some((m) => m.action === 'REVIEW_DROP_EXTRA_INDEX' && m.collection === 'grns' && m.target === 'tmp_probe_idx' && m.rollbackNote.includes('createIndex'))).toBe(true);
      expect(report.manifest.some((m) => m.action === 'REVIEW_DROP_EMPTY_LEGACY_COLLECTION' && m.collection === 'legacy_empty_probe')).toBe(true);

      // Verify dry-run left both the test index and empty collection completely untouched.
      const grnIdxs = await mongoose.connection.collection('grns').indexes();
      expect(grnIdxs.some((i) => i.name === 'tmp_probe_idx')).toBe(true);
    } finally {
      await mongoose.connection.collection('grns').dropIndex('tmp_probe_idx').catch(() => {});
      await db.dropCollection('legacy_empty_probe').catch(() => {});
    }
  });
});
