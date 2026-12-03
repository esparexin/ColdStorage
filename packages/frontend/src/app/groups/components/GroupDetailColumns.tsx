import React from 'react';
import { ArrowRightLeft, MinusCircle } from 'lucide-react';
import type { Grn } from '@cold-storage/contracts';
import { Badge, Button } from '@/components/ui';
import type { DataTableColumn } from '@/components/ui/DataTable';
import styles from '../page.module.css';

interface CreateGroupDetailColumnsParams {
  canManage: boolean;
  unassigningId: string | null;
  onMoveGrn: (grnId: string) => void;
  onUnassign: (grnId: string) => void;
}

export function createGroupDetailColumns({
  canManage,
  unassigningId,
  onMoveGrn,
  onUnassign,
}: CreateGroupDetailColumnsParams): DataTableColumn<Grn>[] {
  return [
    {
      key: 'grnNumber',
      header: 'GRN #',
      sortable: true,
      sortType: 'text',
      sortAccessor: (g) => g.grnNumber,
      render: (g) => (
        <span style={{ fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>
          {g.grnNumber}
        </span>
      ),
    },
    {
      key: 'commodity',
      header: 'Commodity',
      sortable: true,
      sortType: 'text',
      sortAccessor: (g) => g.commodityName,
      render: (g) => g.commodityName,
    },
    {
      key: 'chamber',
      header: 'Chamber',
      sortable: true,
      sortType: 'text',
      sortAccessor: (g) => g.chamber,
      render: (g) => g.chamber,
    },
    {
      key: 'inwardBags',
      header: 'Inward Bags',
      render: (g) => `${g.bags} (${g.smallBags}S / ${g.bigBags}B)`,
    },
    {
      key: 'closingBags',
      header: 'On-Hand Stock',
      sortable: true,
      sortType: 'number',
      sortAccessor: (g) => g.closingBags ?? g.bags,
      render: (g) => (
        <span style={{ fontWeight: 'var(--font-semibold)' }}>{g.closingBags ?? g.bags} bags</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (g) => (
        <Badge variant={g.status === 'OPEN' ? 'success' : 'neutral'}>{g.status}</Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (g) =>
        canManage ? (
          <div className={styles.tableActions}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onMoveGrn(g.id)}
              aria-label={`Move GRN ${g.grnNumber}`}
              leftIcon={<ArrowRightLeft size={14} aria-hidden="true" />}
            >
              Move
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onUnassign(g.id)}
              isLoading={unassigningId === g.id}
              aria-label={`Unassign GRN ${g.grnNumber}`}
              leftIcon={<MinusCircle size={14} aria-hidden="true" />}
            >
              Unassign
            </Button>
          </div>
        ) : null,
    },
  ];
}
