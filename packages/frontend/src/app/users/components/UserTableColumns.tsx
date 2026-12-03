'use client';

import React from 'react';
import type { UserSummary } from '@cold-storage/contracts';
import { Badge, type DataTableColumn } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import { getUserRoleBadgeVariant, resolveUserRoleLabel } from '../hooks/userEditPayload.helper';
import { UserRowActions } from './UserRowActions';
import { renderUserFacilities, renderUserSecurity } from './UserTableCells';
import styles from '../page.module.css';

interface BuildUserColumnsOptions {
  facilityNameMap: Map<string, string>;
  roleDisplayById?: Map<string, string>;
  currentUserId: string | null;
  actionsBusy: boolean;
  onEditUser: (user: UserSummary) => void;
  onResetPassword: (user: UserSummary) => void;
  onToggleStatus: (user: UserSummary) => void;
}

export function buildUserTableColumns({
  facilityNameMap,
  roleDisplayById,
  currentUserId,
  actionsBusy,
  onEditUser,
  onResetPassword,
  onToggleStatus,
}: BuildUserColumnsOptions): DataTableColumn<UserSummary>[] {
  return [
    {
      key: 'user',
      header: 'User',
      sortable: true,
      sortType: 'text',
      sortAccessor: (u) => u.fullName,
      render: (u) => (
        <div className={styles.userInfo}>
          <span className={styles.userName}>{u.fullName}</span>
          <span className={styles.userHandle}>@{u.username}</span>
        </div>
      ),
    },
    {
      key: 'employeeId',
      header: 'Emp ID',
      sortable: true,
      sortType: 'text',
      sortAccessor: (u) => u.employeeId,
      render: (u) => <span className={styles.codeText}>{u.employeeId}</span>,
    },
    {
      key: 'role',
      header: 'Role',
      sortable: true,
      sortType: 'text',
      sortAccessor: (u) => resolveUserRoleLabel(u, roleDisplayById),
      render: (u) => (
        <Badge variant={getUserRoleBadgeVariant(u.role)}>
          {resolveUserRoleLabel(u, roleDisplayById)}
        </Badge>
      ),
    },
    {
      key: 'facilities',
      header: 'Assigned Facilities',
      render: (u) => renderUserFacilities(u, facilityNameMap),
    },
    {
      key: 'contact',
      header: 'Mobile / Email',
      render: (u) => (
        <div className={styles.userInfo}>
          <span>{u.mobile}</span>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {u.email}
          </span>
        </div>
      ),
    },
    { key: 'security', header: 'Security State', render: renderUserSecurity },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortType: 'text',
      sortAccessor: (u) => u.status,
      render: (u) => (
        <Badge variant={u.status === 'ACTIVE' ? 'success' : 'danger'}>{u.status}</Badge>
      ),
    },
    {
      key: 'lastLogin',
      header: 'Last Login',
      sortable: true,
      sortType: 'date',
      sortAccessor: (u) => u.lastLoginAt,
      render: (u) => (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
          {formatDisplayDate(u.lastLoginAt, { fallback: 'Never' })}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Lifecycle Actions',
      render: (u) => (
        <UserRowActions
          user={u}
          isSelf={u.id === currentUserId}
          busy={actionsBusy}
          onEdit={onEditUser}
          onResetPassword={onResetPassword}
          onToggleStatus={onToggleStatus}
        />
      ),
    },
  ];
}
