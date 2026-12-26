'use client';

import React, { useMemo } from 'react';
import type { Group } from '@cold-storage/contracts';
import { DataTable } from '@/components/ui';
import { createGroupColumns } from './GroupColumns';

interface GroupTableProps {
  groups: Group[];
  canManage: boolean;
  canDelete: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  totalGroups: number;
  onPageChange: (newPage: number) => void;
  onViewDetails: (group: Group) => void;
  onEdit: (group: Group) => void;
  onAssign: (group: Group) => void;
  onDelete: (group: Group) => void;
}

export function GroupTable({
  groups,
  canManage,
  canDelete,
  page,
  pageSize,
  totalPages,
  totalGroups,
  onPageChange,
  onViewDetails,
  onEdit,
  onAssign,
  onDelete,
}: GroupTableProps) {
  const columns = useMemo(
    () =>
      createGroupColumns({
        canManage,
        canDelete,
        onViewDetails,
        onEdit,
        onAssign,
        onDelete,
      }),
    [canManage, canDelete, onViewDetails, onEdit, onAssign, onDelete],
  );

  return (
    <DataTable<Group>
      columns={columns}
      rows={groups}
      rowKey={(g) => g.id}
      caption="Groups of Goods"
      onRowClick={onViewDetails}
      pagination={{
        page,
        pageSize,
        totalPages,
        totalRecords: totalGroups,
        onPageChange,
      }}
    />
  );
}
