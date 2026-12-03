'use client';

import React from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { Facility } from '@cold-storage/contracts';
import { Badge, Button, type DataTableColumn } from '@/components/ui';
import styles from './FacilitySection.module.css';

interface BuildFacilityColumnsOptions {
  togglingId: string | null;
  onEdit: (facility: Facility) => void;
  onToggleActive: (facility: Facility) => void;
  onRequestDelete: (facility: Facility) => void;
}

export function buildFacilityColumns({
  togglingId,
  onEdit,
  onToggleActive,
  onRequestDelete,
}: BuildFacilityColumnsOptions): DataTableColumn<Facility>[] {
  return [
    {
      key: 'name',
      header: 'Facility',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.name,
      render: (row) => <span style={{ fontWeight: 'var(--font-semibold)' }}>{row.name}</span>,
    },
    {
      key: 'code',
      header: 'Code',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.code,
      render: (row) => <code>{row.code}</code>,
    },
    { key: 'address', header: 'Address', render: (row) => row.address || '—' },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => (row.isActive ? 'Active' : 'Inactive'),
      render: (row) => (
        <Badge variant={row.isActive ? 'success' : 'neutral'}>
          {row.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className={styles.rowActions}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onEdit(row)}
            aria-label={`Edit facility ${row.name}`}
            leftIcon={<Pencil size={13} aria-hidden="true" />}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={togglingId === row.id}
            onClick={() => onToggleActive(row)}
            aria-label={`${row.isActive ? 'Deactivate' : 'Activate'} facility ${row.name}`}
          >
            {row.isActive ? 'Deactivate' : 'Activate'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onRequestDelete(row)}
            aria-label={`Delete facility ${row.name}`}
            leftIcon={<Trash2 size={13} aria-hidden="true" />}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];
}
