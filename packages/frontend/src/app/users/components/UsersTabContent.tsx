'use client';

import React from 'react';
import type { useUsersPageState } from '../hooks/useUsersPageState';
import { RolesSection } from './RolesSection';
import { UserFilterBar } from './UserFilterBar';
import { UserTable } from './UserTable';
import styles from '../page.module.css';

interface UsersTabContentProps {
  state: ReturnType<typeof useUsersPageState>;
  canManageRoles: boolean;
  currentUserId: string | null;
}

export function UsersTabContent({
  state,
  canManageRoles,
  currentUserId,
}: UsersTabContentProps) {
  const { rolesState, usersState, lifecycle } = state;

  if (state.activeTab === 'users') {
    return (
      <>
        <UserFilterBar
          searchTerm={usersState.searchTerm}
          onSearchChange={usersState.setSearchTerm}
          roleFilter={usersState.roleFilter}
          onRoleFilterChange={usersState.setRoleFilter}
          availableRoles={rolesState.roles}
        />

        <section className={styles.tableSection}>
          <UserTable
            users={usersState.filteredUsers}
            totalUsers={usersState.totalUsers}
            loading={usersState.loadingUsers}
            error={usersState.loadError}
            onRetry={() => void usersState.fetchUsers()}
            page={usersState.page}
            totalPages={usersState.totalPages}
            searchTerm={usersState.searchTerm}
            roleFilter={usersState.roleFilter}
            facilityNameMap={usersState.facilityNameMap}
            roleDisplayById={state.roleDisplayById}
            currentUserId={currentUserId}
            actionsBusy={lifecycle.saving}
            onPageChange={usersState.setPage}
            onOpenCreate={() => state.setShowModal(true)}
            onEditUser={state.setEditingUser}
            onResetPassword={state.setResettingUser}
            onToggleStatus={(target) => void state.handleToggleStatus(target)}
          />
        </section>
      </>
    );
  }

  return (
    <RolesSection
      users={usersState.users}
      roles={rolesState.roles}
      loading={rolesState.loading}
      error={rolesState.error}
      saving={rolesState.saving}
      actionError={rolesState.actionError}
      canManageRoles={canManageRoles}
      showCreate={state.showCreateRole}
      onShowCreateChange={state.setShowCreateRole}
      onCreateRole={rolesState.createRole}
      onUpdateRole={rolesState.updateRole}
      onDeleteRole={rolesState.deleteRole}
      onRetryRoles={() => void rolesState.fetchRoles()}
      onActionErrorChange={rolesState.setActionError}
      onChanged={() => {
        void rolesState.fetchRoles();
        void usersState.fetchUsers();
      }}
    />
  );
}
