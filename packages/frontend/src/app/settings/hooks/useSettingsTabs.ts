'use client';

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { isTabId, type SettingsTabId } from '../components/SettingsTabs';

interface SettingsTabFormControls {
  isOrgDirty: boolean;
  isBackupDirty: boolean;
  revertOrgChanges: () => void;
  revertBackupChanges: () => void;
  handleSaveOrganization: () => Promise<boolean>;
  handleSaveBackupPolicy: () => Promise<boolean>;
}

/** Coordinates active settings tab URL state, per-section edit mode, and unsaved-changes guard. */
export function useSettingsTabs(form: SettingsTabFormControls) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const rawTab = searchParams.get('tab');
  const activeTab: SettingsTabId = isTabId(rawTab) ? rawTab : 'organization';

  const [isEditingOrg, setIsEditingOrg] = useState(false);
  const [isEditingBackup, setIsEditingBackup] = useState(false);
  const [pendingTab, setPendingTab] = useState<SettingsTabId | null>(null);

  const hasUnsavedEdits =
    (isEditingOrg && form.isOrgDirty) || (isEditingBackup && form.isBackupDirty);

  const { attemptExit, isConfirmOpen, confirmExit, cancelExit } = useUnsavedChanges(hasUnsavedEdits);

  const navigateToTab = useCallback(
    (tab: SettingsTabId) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set('tab', tab);
      router.push(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const discardEditsAndClose = useCallback(() => {
    form.revertOrgChanges();
    form.revertBackupChanges();
    setIsEditingOrg(false);
    setIsEditingBackup(false);
  }, [form]);

  const handleRequestTab = useCallback(
    (tab: SettingsTabId) => {
      if (tab === activeTab) return;
      if (!hasUnsavedEdits) {
        navigateToTab(tab);
        return;
      }
      setPendingTab(tab);
      attemptExit(() => {});
    },
    [activeTab, attemptExit, hasUnsavedEdits, navigateToTab],
  );

  const handleConfirmLeave = useCallback(() => {
    confirmExit();
    discardEditsAndClose();
    if (pendingTab) {
      navigateToTab(pendingTab);
      setPendingTab(null);
    }
  }, [confirmExit, discardEditsAndClose, navigateToTab, pendingTab]);

  const handleCancelLeave = useCallback(() => {
    cancelExit();
    setPendingTab(null);
  }, [cancelExit]);

  const handleSaveOrg = useCallback(async () => {
    const ok = await form.handleSaveOrganization();
    if (ok) setIsEditingOrg(false);
  }, [form]);

  const handleSaveBackup = useCallback(async () => {
    const ok = await form.handleSaveBackupPolicy();
    if (ok) setIsEditingBackup(false);
  }, [form]);

  return {
    activeTab,
    isEditingOrg,
    setIsEditingOrg,
    isEditingBackup,
    setIsEditingBackup,
    isConfirmOpen,
    handleRequestTab,
    handleConfirmLeave,
    handleCancelLeave,
    handleSaveOrg,
    handleSaveBackup,
  };
}
