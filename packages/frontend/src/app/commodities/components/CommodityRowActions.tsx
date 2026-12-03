'use client';

import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { Commodity } from '@cold-storage/contracts';
import { Button } from '@/components/ui';

interface CommodityRowActionsProps {
  row: Commodity;
  togglingId?: string | null;
  onEdit?: (commodity: Commodity) => void;
  onManageRates: (commodity: Commodity) => void;
  onToggleActive: (commodity: Commodity) => void;
  onRequestDeactivate?: (commodity: Commodity) => void;
}

export function CommodityRowActions({
  row,
  togglingId,
  onEdit,
  onManageRates,
  onToggleActive,
  onRequestDeactivate,
}: CommodityRowActionsProps) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
      {onEdit && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => onEdit(row)}
          title={`Edit ${row.name}`}
          aria-label={`Edit commodity ${row.name}`}
        >
          Edit
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={() => onManageRates(row)}
        title={`Manage rates for ${row.name}`}
        aria-label={`Manage rates for commodity ${row.name}`}
      >
        Rates
      </Button>
      <Button
        variant={row.isActive ? 'dangerOutline' : 'outline'}
        size="sm"
        disabled={togglingId === row.id}
        onClick={() => {
          if (row.isActive && onRequestDeactivate) {
            onRequestDeactivate(row);
          } else {
            void onToggleActive(row);
          }
        }}
        title={row.isActive ? 'Deactivate commodity' : 'Activate commodity'}
        aria-label={`${row.isActive ? 'Deactivate' : 'Activate'} commodity ${row.name}`}
        leftIcon={
          row.isActive ? (
            <XCircle size={13} aria-hidden="true" color="var(--color-danger)" />
          ) : (
            <CheckCircle2 size={13} aria-hidden="true" color="var(--color-success)" />
          )
        }
      >
        {row.isActive ? 'Deactivate' : 'Activate'}
      </Button>
    </div>
  );
}
