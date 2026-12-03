import { describe, expect, it } from 'vitest';
import type { SystemSettings } from '@cold-storage/contracts';
import {
  buildSettingsPayload,
  INITIAL_FORM_SNAPSHOT,
  isBackupSnapshotDirty,
  isOrgSnapshotDirty,
  isSnapshotDirty,
  revertBackupSnapshot,
  revertOrgSnapshot,
  toSnapshot,
  validateBackupFields,
  validateOrgFields,
} from '../settingsFormUtils';

describe('settingsFormUtils', () => {
  const sampleSettings: SystemSettings = {
    orgName: 'Himalaya Cold Storage',
    address: 'NH-44, Karnal',
    contact: '+91-9876543210',
    gstin: '06ABCDE1234F1Z5',
    logoAssetId: 'asset-1',
    printFooter: 'Thank you',
    timezone: 'Asia/Kolkata',
    backupPolicy: {
      retentionDays: 45,
      backupEnabled: false,
    },
  };

  it('maps SystemSettings to FormSnapshot with defaults', () => {
    const snap = toSnapshot(sampleSettings);
    expect(snap.orgName).toBe('Himalaya Cold Storage');
    expect(snap.retentionDays).toBe(45);
    expect(snap.backupEnabled).toBe(false);
    expect(snap.logoAssetId).toBe('asset-1');
  });

  it('tracks overall, org-only, and backup-only dirty states independently', () => {
    const base = { ...INITIAL_FORM_SNAPSHOT, orgName: 'Org A', address: 'Addr', contact: '123' };
    expect(isSnapshotDirty(base, null)).toBe(false);
    expect(isSnapshotDirty(base, base)).toBe(false);

    const orgEdited = { ...base, orgName: 'Org B' };
    expect(isSnapshotDirty(orgEdited, base)).toBe(true);
    expect(isOrgSnapshotDirty(orgEdited, base)).toBe(true);
    expect(isBackupSnapshotDirty(orgEdited, base)).toBe(false);

    const backupEdited = { ...base, retentionDays: 60 };
    expect(isOrgSnapshotDirty(backupEdited, base)).toBe(false);
    expect(isBackupSnapshotDirty(backupEdited, base)).toBe(true);
  });

  it('reverts only the requested section while preserving the other section', () => {
    const base = {
      ...INITIAL_FORM_SNAPSHOT,
      orgName: 'Original Org',
      address: 'Addr',
      contact: '999',
      retentionDays: 30,
      backupEnabled: true,
    };
    const bothEdited = {
      ...base,
      orgName: 'Edited Org',
      retentionDays: 90,
      backupEnabled: false,
    };

    const orgReverted = revertOrgSnapshot(bothEdited, base);
    expect(orgReverted.orgName).toBe('Original Org');
    expect(orgReverted.retentionDays).toBe(90);
    expect(orgReverted.backupEnabled).toBe(false);

    const backupReverted = revertBackupSnapshot(bothEdited, base);
    expect(backupReverted.orgName).toBe('Edited Org');
    expect(backupReverted.retentionDays).toBe(30);
    expect(backupReverted.backupEnabled).toBe(true);
  });

  it('validates org fields, GSTIN, and backup retention bounds', () => {
    expect(
      validateOrgFields({
        orgName: '',
        address: 'Addr',
        contact: '123',
        gstin: '',
        printFooter: '',
        timezone: 'Asia/Kolkata',
      }),
    ).toContain('required');

    expect(
      validateOrgFields({
        orgName: 'Org',
        address: 'Addr',
        contact: '123',
        gstin: 'BADGSTIN',
        printFooter: '',
        timezone: 'Asia/Kolkata',
      }),
    ).toContain('GSTIN');

    expect(
      validateOrgFields({
        orgName: 'Org',
        address: 'Addr',
        contact: '123',
        gstin: '09abcde1234f1z5',
        printFooter: '',
        timezone: 'Asia/Kolkata',
      }),
    ).toBeNull();

    expect(validateBackupFields(0)).toContain('1 and 365');
    expect(validateBackupFields(366)).toContain('1 and 365');
    expect(validateBackupFields(30)).toBeNull();
  });

  it('builds trimmed SystemSettings payload', () => {
    const payload = buildSettingsPayload({
      ...INITIAL_FORM_SNAPSHOT,
      orgName: '  Cold Co  ',
      address: '  Plot 5  ',
      contact: '  9876543210  ',
      gstin: '  09abcde1234f1z5 ',
      printFooter: '  Footer  ',
      timezone: '  ',
      logoAssetId: null,
    });
    expect(payload.orgName).toBe('Cold Co');
    expect(payload.gstin).toBe('09ABCDE1234F1Z5');
    expect(payload.timezone).toBe('Asia/Kolkata');
    expect(payload.logoAssetId).toBeUndefined();
  });
});
