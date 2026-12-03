import React from 'react';
import type { Commodity, CommodityRate } from '@cold-storage/contracts';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui';
import {
  formatCommodityRateValue,
  getCommodityRateValue,
  type CommodityRatesFormState,
} from './commodityRates.helper';
import { CommodityRowActions } from './CommodityRowActions';

interface CreateCommodityColumnsParams {
  ratesMap?: Record<string, CommodityRate[]>;
  ratesLoading?: boolean;
  canManage: boolean;
  togglingId?: string | null;
  onToggleActive: (commodity: Commodity) => void;
  onRequestDeactivate?: (commodity: Commodity) => void;
  onManageRates: (commodity: Commodity) => void;
  onEdit?: (commodity: Commodity) => void;
}

const RATE_COLUMNS: Array<{
  key: keyof CommodityRatesFormState;
  group: 'seasonal' | 'monthly';
  header: string;
}> = [
  { key: 'seasonalSmall', group: 'seasonal', header: 'Small' },
  { key: 'seasonalBig', group: 'seasonal', header: 'Big' },
  { key: 'monthlySmall', group: 'monthly', header: 'Small' },
  { key: 'monthlyBig', group: 'monthly', header: 'Big' },
];

function renderRateCell(
  val: number | '',
  commodityId: string,
  ratesMap?: Record<string, CommodityRate[]>,
  ratesLoading?: boolean,
) {
  if (ratesLoading && !ratesMap?.[commodityId]) {
    return <span style={{ color: 'var(--color-text-muted)' }}>…</span>;
  }
  if (typeof val !== 'number') {
    return <span style={{ color: 'var(--color-text-muted)' }}>—</span>;
  }
  return (
    <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 'var(--font-medium)' }}>
      {formatCommodityRateValue(val)}
    </span>
  );
}

export function createCommodityColumns({
  ratesMap,
  ratesLoading,
  canManage,
  togglingId,
  onToggleActive,
  onRequestDeactivate,
  onManageRates,
  onEdit,
}: CreateCommodityColumnsParams): DataTableColumn<Commodity>[] {
  return [
    {
      key: 'name',
      header: 'Commodity Name',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.name,
      render: (row) => (
        <span style={{ fontWeight: 'var(--font-semibold)', color: 'var(--color-text-primary)' }}>
          {row.name}
        </span>
      ),
    },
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
      key: 'seasonDuration',
      header: 'Season',
      render: (row) => (
        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-medium)' }}>
          {row.seasonDuration === 'Seasonal_3M' ? '3 Months' : '10 Months'}
        </span>
      ),
    },
    {
      key: 'hamaliRate',
      header: 'Hamali',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => row.hamaliRate ?? 0,
      render: (row) => (
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
          {row.hamaliRate ? `₹${row.hamaliRate}/bag` : '—'}
        </span>
      ),
    },
    ...RATE_COLUMNS.map((col) => ({
      key: col.key,
      group: col.group,
      header: col.header,
      align: 'right' as const,
      borderLeft: true,
      render: (row: Commodity) =>
        renderRateCell(getCommodityRateValue(ratesMap, row.id, col.key), row.id, ratesMap, ratesLoading),
    })),
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            borderLeft: true,
            align: 'right' as const,
            render: (row: Commodity) => (
              <CommodityRowActions
                row={row}
                togglingId={togglingId}
                onEdit={onEdit}
                onManageRates={onManageRates}
                onToggleActive={onToggleActive}
                onRequestDeactivate={onRequestDeactivate}
              />
            ),
          },
        ]
      : []),
  ];
}
