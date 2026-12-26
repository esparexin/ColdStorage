'use client';

import React, { useMemo } from 'react';
import type { Commodity, CommodityRate } from '@cold-storage/contracts';
import { DataTable, type DataTableColumnGroup } from '@/components/ui/DataTable';
import { createCommodityColumns } from './CommodityTableColumns';

interface CommodityTableProps {
  commodities: Commodity[];
  ratesMap?: Record<string, CommodityRate[]>;
  ratesLoading?: boolean;
  canManage: boolean;
  togglingId?: string | null;
  page: number;
  pageSize: number;
  totalPages: number;
  totalCommodities: number;
  onPageChange: (page: number) => void;
  onToggleActive: (commodity: Commodity) => void;
  onRequestDeactivate?: (commodity: Commodity) => void;
  onManageRates: (commodity: Commodity) => void;
  onEdit?: (commodity: Commodity) => void;
}

const RATE_GROUPS: DataTableColumnGroup[] = [
  { key: 'seasonal', header: 'Seasonal', align: 'center', borderLeft: true },
  { key: 'monthly', header: 'Monthly', align: 'center', borderLeft: true },
];

export function CommodityTable({
  commodities,
  ratesMap,
  ratesLoading,
  canManage,
  togglingId,
  page,
  pageSize,
  totalPages,
  totalCommodities,
  onPageChange,
  onToggleActive,
  onRequestDeactivate,
  onManageRates,
  onEdit,
}: CommodityTableProps) {
  const columns = useMemo(
    () =>
      createCommodityColumns({
        ratesMap,
        ratesLoading,
        canManage,
        togglingId,
        onToggleActive,
        onRequestDeactivate,
        onManageRates,
        onEdit,
      }),
    [ratesMap, ratesLoading, canManage, togglingId, onToggleActive, onRequestDeactivate, onManageRates, onEdit],
  );

  return (
    <DataTable
      columns={columns}
      groups={RATE_GROUPS}
      rows={commodities}
      rowKey={(row) => row.id}
      onRowClick={canManage ? onManageRates : undefined}
      pagination={{
        page,
        pageSize,
        totalPages,
        totalRecords: totalCommodities,
        onPageChange,
      }}
      caption="Commodity catalog"
    />
  );
}
