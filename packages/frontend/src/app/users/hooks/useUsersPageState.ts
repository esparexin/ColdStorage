'use client';

import { useMemo, useState } from 'react';
import type { UserSummary } from '@cold-storage/contracts';
import type { UsersTab } from '../components/UsersPageHeader';
import { useRolesData } from './useRolesData';
import { useUserLifecycle, type UserEditDraft } from './useUserLifecycle';
import { useUsersData } from './useUsersData';

/** Coordinates users/roles data, active tab, modal visibility, and lifecycle mutation feedback. */
export function useUsersPageState(canManage: boolean) {
  const [activeTab, setActiveTab] = useState<UsersTab>('users');
  const [showModal, setShowModal] = useState(false);
  const [showCreateRole, setShowCreateRole] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<UserSummary | null>(null);
  const [resettingUser, setResettingUser] = useState<UserSummary | null>(null);

  const rolesState = useRolesData(canManage);
  const usersState = useUsersData(canManage, rolesState.roles);
  const lifecycle = useUserLifecycle(() => {
    void usersState.fetchUsers();
  });

  const roleDisplayById = useMemo(
    () => new Map(rolesState.roles.map((r) => [r.id, `${r.displayName} (${r.key})`])),
    [rolesState.roles],
  );

  const handleEditUser = async (userId: string, draft: UserEditDraft) => {
    const updated = await lifecycle.submitEdit(userId, draft);
    if (updated) {
      setActionSuccess(`Account "${updated.username}" updated successfully.`);
    }
    return updated !== null;
  };

  const handleResetPassword = async (userId: string, temporaryPassword: string) => {
    const ok = await lifecycle.resetPassword(userId, temporaryPassword);
    if (ok) {
      setActionSuccess('Temporary password issued. The user must change it at first login.');
    }
    return ok;
  };

  const handleToggleStatus = async (target: UserSummary) => {
    const nextStatus = target.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    const ok = await lifecycle.setUserStatus(target, nextStatus);
    if (ok) {
      setActionSuccess(
        nextStatus === 'DISABLED'
          ? `Account "${target.username}" disabled and its sessions revoked.`
          : `Account "${target.username}" re-enabled.`,
      );
    }
  };

  return {
    activeTab,
    setActiveTab,
    showModal,
    setShowModal,
    showCreateRole,
    setShowCreateRole,
    actionSuccess,
    setActionSuccess,
    editingUser,
    setEditingUser,
    resettingUser,
    setResettingUser,
    rolesState,
    usersState,
    lifecycle,
    roleDisplayById,
    handleEditUser,
    handleResetPassword,
    handleToggleStatus,
  };
}
