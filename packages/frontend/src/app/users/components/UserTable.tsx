'use client';

import React, { useMemo } from 'react';
import type { UserSummary } from '@cold-storage/contracts';
import { DataTable } from '@/components/ui/DataTable';
import { EMPTY_MESSAGES, LOADING_LABELS } from '@/components/ui/stateCopy';
import { PAGE_SIZE } from '../hooks/useUsersData';
import { buildUserTableColumns } from './UserTableColumns';

interface UserTableProps {
  users: UserSummary[];
  totalUsers: number;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  page: number;
  totalPages: number;
  searchTerm: string;
  roleFilter: string;
  facilityNameMap: Map<string, string>;
  roleDisplayById?: Map<string, string>;
  currentUserId: string | null;
  actionsBusy: boolean;
  onPageChange: (newPage: number) => void;
  onOpenCreate: () => void;
  onEditUser: (user: UserSummary) => void;
  onResetPassword: (user: UserSummary) => void;
  onToggleStatus: (user: UserSummary) => void;
}

export function UserTable({
  users,
  totalUsers,
  loading,
  error,
  onRetry,
  page,
  totalPages,
  searchTerm,
  roleFilter,
  facilityNameMap,
  roleDisplayById,
  currentUserId,
  actionsBusy,
  onPageChange,
  onOpenCreate,
  onEditUser,
  onResetPassword,
  onToggleStatus,
}: UserTableProps) {
  const columns = useMemo(
    () =>
      buildUserTableColumns({
        facilityNameMap,
        roleDisplayById,
        currentUserId,
        actionsBusy,
        onEditUser,
        onResetPassword,
        onToggleStatus,
      }),
    [facilityNameMap, roleDisplayById, currentUserId, actionsBusy, onEditUser, onResetPassword, onToggleStatus],
  );

  return (
    <DataTable
      columns={columns}
      rows={users}
      rowKey={(u) => u.id}
      caption="User accounts"
      loading={loading}
      loadingLabel={LOADING_LABELS.users}
      error={error}
      onRetry={onRetry}
      onRowClick={onEditUser}
      emptyMessage={
        searchTerm || roleFilter ? EMPTY_MESSAGES.usersFiltered : EMPTY_MESSAGES.usersEmpty
      }
      emptyAction={
        !searchTerm && !roleFilter
          ? {
              label: 'Provision First User',
              onClick: onOpenCreate,
              id: 'empty-create-user-btn',
            }
          : undefined
      }
      pagination={{
        page,
        pageSize: PAGE_SIZE,
        totalPages,
        totalRecords: totalUsers,
        onPageChange,
      }}
    />
  );
}
