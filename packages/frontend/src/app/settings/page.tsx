'use client';

import React, { Suspense } from 'react';
import { ConfirmDialog, FeedbackStates } from '@/components/ui';
import { ACCESS_MESSAGES, ERROR_TITLES, LOADING_LABELS } from '@/components/ui/stateCopy';
import { usePermissions } from '@/hooks/usePermissions';
import { SettingsHeader } from './components/SettingsHeader';
import { SettingsTabPanels } from './components/SettingsTabPanels';
import { SettingsTabs } from './components/SettingsTabs';
import { useSettingsForm } from './hooks/useSettingsForm';
import { useSettingsTabs } from './hooks/useSettingsTabs';
import styles from './page.module.css';

function SettingsPageInner() {
  const { hasPermission } = usePermissions();
  const canManageSettings = hasPermission('settings:manage');

  const form = useSettingsForm();
  const tabs = useSettingsTabs(form);

  if (!canManageSettings) {
    return (
      <FeedbackStates.Error
        title={ERROR_TITLES.accessRestricted}
        message={ACCESS_MESSAGES.settings}
      />
    );
  }

  if (form.isLoadingSettings && !form.settings) {
    return <FeedbackStates.Loading label={LOADING_LABELS.settings} />;
  }

  return (
    <div className={styles.page}>
      <SettingsHeader isConfigured={form.isConfigured} />
      <SettingsTabs activeTab={tabs.activeTab} onRequestTab={tabs.handleRequestTab} />

      <SettingsTabPanels
        activeTab={tabs.activeTab}
        form={form}
        isEditingOrg={tabs.isEditingOrg}
        setIsEditingOrg={tabs.setIsEditingOrg}
        isEditingBackup={tabs.isEditingBackup}
        setIsEditingBackup={tabs.setIsEditingBackup}
        onSaveOrg={() => void tabs.handleSaveOrg()}
        onSaveBackup={() => void tabs.handleSaveBackup()}
      />

      <ConfirmDialog
        isOpen={tabs.isConfirmOpen}
        title="Unsaved Changes"
        message="Your edits have not been saved. Discard them and switch sections?"
        cancelLabel="Stay"
        confirmLabel="Discard and switch"
        onCancel={tabs.handleCancelLeave}
        onConfirm={tabs.handleConfirmLeave}
      />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<FeedbackStates.Loading label={LOADING_LABELS.settings} />}>
      <SettingsPageInner />
    </Suspense>
  );
}
