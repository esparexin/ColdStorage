import { describe, expect, it } from 'vitest';
import { systemSettingsSchema } from '../settings.js';

describe('systemSettingsSchema retentionDays bounds', () => {
  const base = {
    orgName: 'Cold Storage Org',
    address: 'Plot 1, Industrial Area',
    contact: '9876543210',
  };

  it('accepts retentionDays within 1..365', () => {
    expect(systemSettingsSchema.safeParse({ ...base, backupPolicy: { retentionDays: 1 } }).success).toBe(true);
    expect(systemSettingsSchema.safeParse({ ...base, backupPolicy: { retentionDays: 365 } }).success).toBe(true);
  });

  it('rejects retentionDays below 1 or above 365', () => {
    expect(systemSettingsSchema.safeParse({ ...base, backupPolicy: { retentionDays: 0 } }).success).toBe(false);
    expect(systemSettingsSchema.safeParse({ ...base, backupPolicy: { retentionDays: 366 } }).success).toBe(false);
  });
});
