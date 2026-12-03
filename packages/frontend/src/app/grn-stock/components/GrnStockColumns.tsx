import React from 'react';
import type { Grn } from '@cold-storage/contracts';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import {
  type MergeInInfo,
  resolveMovementDate,
  resolveMovementType,
} from '../utils/grnStockMovementColumn.helper';
import { GrnStockRowActions, MovementTypeBadge, ReceivedBagsCell } from './GrnStockRowCells';

export type { MergeInInfo };

interface CreateGrnStockColumnsParams {
  onOpenMovement: (grn: Grn) => void;
  onMerge?: (grn: Grn) => void;
  mergeInMap?: Map<string, MergeInInfo>;
}

export function createGrnStockColumns({
  onOpenMovement,
  onMerge,
  mergeInMap,
}: CreateGrnStockColumnsParams): DataTableColumn<Grn>[] {
  return [
    {
      key: 'date',
      header: 'Inward Date',
      sortable: true,
      sortType: 'date',
      sortAccessor: (row) => row.date,
      render: (row) => (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
          {formatDisplayDate(row.date)}
        </span>
      ),
    },
    {
      key: 'grnNumber',
      header: 'GRN #',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.grnNumber,
      render: (row) => (
        <span style={{ fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)', whiteSpace: 'nowrap' }}>
          {row.grnNumber}
        </span>
      ),
    },
    {
      key: 'customerName',
      header: 'Customer',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.customerName,
      render: (row) => <span style={{ fontWeight: 'var(--font-medium)' }}>{row.customerName}</span>,
    },
    {
      key: 'commodityName',
      header: 'Commodity',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.commodityName,
      render: (row) => row.commodityName,
    },
    {
      key: 'bags',
      header: 'Received',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => row.bags,
      render: (row) => <ReceivedBagsCell row={row} />,
    },
    {
      key: 'netDeliveredBags',
      header: 'Outward',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => row.netDeliveredBags ?? 0,
      render: (row) => {
        const outward = row.netDeliveredBags ?? 0;
        const color = outward > 0 ? 'var(--color-text-primary)' : 'var(--color-text-muted)';
        return (
          <span style={{ fontVariantNumeric: 'tabular-nums', color }}>
            {outward > 0 ? outward.toLocaleString('en-IN') : '—'}
          </span>
        );
      },
    },
    {
      key: 'closingBags',
      header: 'Balance',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => row.closingBags ?? row.bags,
      render: (row) => (
        <span style={{ fontWeight: 'var(--font-bold)', fontVariantNumeric: 'tabular-nums', color: 'var(--color-text-primary)' }}>
          {(row.closingBags ?? row.bags).toLocaleString('en-IN')}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.status,
      render: (row) => <Badge variant={row.status === 'CLOSED' ? 'neutral' : 'warning'}>{row.status}</Badge>,
    },
    {
      key: 'type',
      header: 'Type',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => resolveMovementType(row, mergeInMap).label,
      render: (row) => <MovementTypeBadge row={row} mergeInMap={mergeInMap} />,
    },
    {
      key: 'closureDate',
      header: 'Movement Date',
      sortable: true,
      sortType: 'date',
      sortAccessor: (row) => {
        const d = resolveMovementDate(row, mergeInMap);
        return d ? new Date(d).getTime() : 0;
      },
      render: (row) => {
        const d = resolveMovementDate(row, mergeInMap);
        return d ? (
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
            {formatDisplayDate(d)}
          </span>
        ) : (
          <span style={{ color: 'var(--color-text-muted)' }}>—</span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => <GrnStockRowActions row={row} onOpenMovement={onOpenMovement} onMerge={onMerge} />,
    },
  ];
}
