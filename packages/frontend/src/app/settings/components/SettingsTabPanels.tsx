'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { OrganizationTab } from './OrganizationTab';
import type { SettingsTabId } from './SettingsTabs';
import type { useSettingsForm } from '../hooks/useSettingsForm';
import styles from '../page.module.css';

const BackupTab = dynamic(() => import('./BackupTab').then((m) => m.BackupTab), { ssr: false });
const BrandLogoSection = dynamic(() => import('./BrandLogoSection').then((m) => m.BrandLogoSection), { ssr: false });
const ConnectivitySection = dynamic(() => import('./ConnectivitySection').then((m) => m.ConnectivitySection), { ssr: false });
const FacilitySection = dynamic(() => import('./FacilitySection').then((m) => m.FacilitySection), { ssr: false });
const PricingExplainerSection = dynamic(() => import('./PricingExplainerSection').then((m) => m.PricingExplainerSection), { ssr: false });

interface SettingsTabPanelsProps {
  activeTab: SettingsTabId;
  form: ReturnType<typeof useSettingsForm>;
  isEditingOrg: boolean;
  setIsEditingOrg: (editing: boolean) => void;
  isEditingBackup: boolean;
  setIsEditingBackup: (editing: boolean) => void;
  onSaveOrg: () => void;
  onSaveBackup: () => void;
}

export function SettingsTabPanels({
  activeTab,
  form,
  isEditingOrg,
  setIsEditingOrg,
  isEditingBackup,
  setIsEditingBackup,
  onSaveOrg,
  onSaveBackup,
}: SettingsTabPanelsProps) {
  return (
    <>
      {activeTab === 'organization' && (
        <OrganizationTab
          orgName={form.orgName}
          setOrgName={form.setOrgName}
          address={form.address}
          setAddress={form.setAddress}
          contact={form.contact}
          setContact={form.setContact}
          gstin={form.gstin}
          setGstin={form.setGstin}
          timezone={form.timezone}
          setTimezone={form.setTimezone}
          printFooter={form.printFooter}
          setPrintFooter={form.setPrintFooter}
          isEditing={isEditingOrg}
          isDirty={form.isOrgDirty}
          saving={form.saving}
          saveSuccess={form.saveSuccess}
          saveError={form.saveError}
          onEdit={() => setIsEditingOrg(true)}
          onCancel={() => {
            form.revertOrgChanges();
            setIsEditingOrg(false);
          }}
          onSave={onSaveOrg}
        />
      )}

      {activeTab === 'logo' && (
        <section
          id="settings-panel-logo"
          role="tabpanel"
          aria-labelledby="settings-tab-logo"
          className={styles.tabPanel}
        >
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Brand Logo</h2>
              <p className={styles.panelDescription}>
                Applied immediately to printed documents. No Edit step needed.
              </p>
            </div>
          </div>
          <BrandLogoSection
            logoAssetId={form.logoAssetId}
            logoUploading={form.logoUploading}
            logoSuccess={form.logoSuccess}
            logoError={form.logoError}
            logoDeleteArmed={form.logoDeleteArmed}
            onCancelDeleteLogo={() => form.setLogoDeleteArmed(false)}
            onLogoUpload={form.handleLogoUpload}
            onDeleteLogo={form.handleDeleteLogo}
          />
        </section>
      )}

      {activeTab === 'backup' && (
        <BackupTab
          retentionDays={form.retentionDays}
          setRetentionDays={form.setRetentionDays}
          backupEnabled={form.backupEnabled}
          setBackupEnabled={form.setBackupEnabled}
          isEditing={isEditingBackup}
          isDirty={form.isBackupDirty}
          saving={form.saving}
          saveSuccess={form.saveSuccess}
          saveError={form.saveError}
          onEdit={() => setIsEditingBackup(true)}
          onCancel={() => {
            form.revertBackupChanges();
            setIsEditingBackup(false);
          }}
          onSave={onSaveBackup}
        />
      )}

      {activeTab === 'pricing' && (
        <div id="settings-panel-pricing" role="tabpanel" aria-labelledby="settings-tab-pricing">
          <div className={styles.tabPanel}>
            <PricingExplainerSection />
          </div>
        </div>
      )}

      {activeTab === 'facilities' && (
        <div id="settings-panel-facilities" role="tabpanel" aria-labelledby="settings-tab-facilities">
          <FacilitySection />
        </div>
      )}

      {activeTab === 'connectivity' && (
        <div
          id="settings-panel-connectivity"
          role="tabpanel"
          aria-labelledby="settings-tab-connectivity"
        >
          <ConnectivitySection />
        </div>
      )}
    </>
  );
}
