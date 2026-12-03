'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from '@/context/SettingsContext';
import { requestApiJson } from '@/lib/api-response';
import { useLogoUpload } from './useLogoUpload';
import {
  buildSettingsPayload,
  createSnapshotFieldSetters,
  INITIAL_FORM_SNAPSHOT,
  isBackupSnapshotDirty,
  isOrgSnapshotDirty,
  isSnapshotDirty,
  revertBackupSnapshot,
  revertOrgSnapshot,
  toSnapshot,
  validateBackupFields,
  validateOrgFields,
  type FormSnapshot,
} from './settingsFormUtils';

export function useSettingsForm() {
  const { settings, isConfigured, isLoadingSettings, refreshSettings } = useSettings();
  const [snapshot, setSnapshot] = useState<FormSnapshot>(INITIAL_FORM_SNAPSHOT);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Snapshot of the server state the form currently reflects. In-progress edits are compared
  // against it to decide whether an incoming server update may overwrite the form.
  const baselineRef = useRef<FormSnapshot | null>(null);

  const hydrate = useCallback((next: FormSnapshot) => {
    setSnapshot(next);
    baselineRef.current = next;
  }, []);

  /** Keeps the dirty-state baseline aligned and updates SettingsContext when the logo changes. */
  const syncLogoAssetId = useCallback(
    (assetId: string | null) => {
      setSnapshot((prev) => ({ ...prev, logoAssetId: assetId }));
      if (baselineRef.current) {
        baselineRef.current = { ...baselineRef.current, logoAssetId: assetId };
      }
      void refreshSettings();
    },
    [refreshSettings],
  );

  const logoUpload = useLogoUpload(syncLogoAssetId);
  const isDirty = isSnapshotDirty(snapshot, baselineRef.current);
  const isOrgDirty = isOrgSnapshotDirty(snapshot, baselineRef.current);
  const isBackupDirty = isBackupSnapshotDirty(snapshot, baselineRef.current);

  const revertOrgChanges = useCallback(() => {
    if (!baselineRef.current) return;
    const base = baselineRef.current;
    setSnapshot((prev) => revertOrgSnapshot(prev, base));
    setSaveError(null);
  }, []);

  const revertBackupChanges = useCallback(() => {
    if (!baselineRef.current) return;
    const base = baselineRef.current;
    setSnapshot((prev) => revertBackupSnapshot(prev, base));
    setSaveError(null);
  }, []);

  // Adopt server state, but never discard edits the operator has not saved yet.
  useEffect(() => {
    if (!settings) return;
    const next = toSnapshot(settings);
    if (baselineRef.current === null || !isDirty) hydrate(next);
  }, [settings, isDirty, hydrate]);

  const saveSection = useCallback(
    async (validate: () => string | null, successMsg: string, failureMsg: string) => {
      const error = validate();
      if (error) {
        setSaveError(error);
        return false;
      }

      setSaving(true);
      setSaveError(null);
      setSaveSuccess(null);
      try {
        await requestApiJson('/api/settings', {
          method: 'PUT',
          jsonBody: buildSettingsPayload(snapshot),
        });
        // Adopt what was just written before refetching, so the form is clean.
        hydrate(snapshot);
        await refreshSettings();
        setSaveSuccess(successMsg);
        return true;
      } catch (err: unknown) {
        setSaveError(err instanceof Error ? err.message : failureMsg);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [hydrate, refreshSettings, snapshot],
  );

  const handleSaveOrganization = async (e?: React.FormEvent) => {
    e?.preventDefault();
    return saveSection(
      () => validateOrgFields(snapshot),
      'Organization details updated successfully.',
      'Failed to update organization details',
    );
  };

  const handleSaveBackupPolicy = async (e?: React.FormEvent) => {
    e?.preventDefault();
    return saveSection(
      () =>
        !isConfigured && validateOrgFields(snapshot)
          ? 'Please configure Organization Identity details first before saving backup policy.'
          : validateBackupFields(snapshot.retentionDays),
      'Backup policy updated successfully.',
      'Failed to update backup policy',
    );
  };

  const setters = useMemo(() => createSnapshotFieldSetters(setSnapshot), []);

  return {
    settings,
    isConfigured,
    isLoadingSettings,
    ...snapshot,
    ...setters,
    isDirty,
    isOrgDirty,
    isBackupDirty,
    revertOrgChanges,
    revertBackupChanges,
    saving,
    saveSuccess,
    saveError,
    ...logoUpload,
    handleSaveOrganization,
    handleSaveBackupPolicy,
  };
}
