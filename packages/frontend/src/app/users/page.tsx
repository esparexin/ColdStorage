'use client';

import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { Banner, Card } from '@/components/ui';
import { ACCESS_MESSAGES } from '@/components/ui/stateCopy';
import { useAuth } from '@/context/AuthContext';
import { useFacility } from '@/context/FacilityContext';
import { usePermissions } from '@/hooks/usePermissions';
import { UserLifecycleModals } from './components/UserLifecycleModals';
import { UsersPageHeader } from './components/UsersPageHeader';
import { UsersTabContent } from './components/UsersTabContent';
import { useUsersPageState } from './hooks/useUsersPageState';
import styles from './page.module.css';

export default function UsersPage() {
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const canManage = hasPermission('user:manage');
  const canManageRoles = hasPermission('role:manage');
  const { availableFacilities } = useFacility();
  const state = useUsersPageState(canManage);

  if (!canManage) {
    return (
      <div className={styles.container}>
        <Card className={styles.restrictedRow}>
          <ShieldAlert size={20} color="var(--color-danger)" aria-hidden="true" />
          <div>
            <p className={styles.unauthorizedTitle}>Access Restricted</p>
            <p className={styles.unauthorizedHint}>{ACCESS_MESSAGES.users}</p>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <UsersPageHeader
        activeTab={state.activeTab}
        onTabChange={state.setActiveTab}
        loadingUsers={state.usersState.loadingUsers}
        loadingRoles={state.rolesState.loading}
        canManageRoles={canManageRoles}
        onRefreshUsers={() => void state.usersState.fetchUsers()}
        onRefreshRoles={() => void state.rolesState.fetchRoles()}
        onProvisionUser={() => state.setShowModal(true)}
        onCreateRole={() => state.setShowCreateRole(true)}
      />

      {state.actionSuccess && <Banner variant="success" message={state.actionSuccess} />}

      <UsersTabContent
        state={state}
        canManageRoles={canManageRoles}
        currentUserId={user?.userId ?? null}
      />

      <UserLifecycleModals
        provisioningOpen={state.showModal}
        editingUser={state.editingUser}
        resettingUser={state.resettingUser}
        availableFacilities={availableFacilities}
        availableRoles={state.rolesState.roles}
        saving={state.lifecycle.saving}
        error={state.lifecycle.actionError}
        onCloseProvisioning={() => state.setShowModal(false)}
        onProvisioned={(msg) => {
          state.setActionSuccess(msg);
          void state.usersState.fetchUsers();
        }}
        onCloseEdit={() => {
          state.setEditingUser(null);
          state.lifecycle.setActionError(null);
        }}
        onSubmitEdit={state.handleEditUser}
        onCloseReset={() => {
          state.setResettingUser(null);
          state.lifecycle.setActionError(null);
        }}
        onSubmitReset={state.handleResetPassword}
      />
    </div>
  );
}
