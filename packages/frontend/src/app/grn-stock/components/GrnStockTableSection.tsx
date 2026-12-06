'use client';

import React, { useMemo } from 'react';
import type { Grn, GrnStatus } from '@cold-storage/contracts';
import { FilterToolbar } from '@/components/ui';
import { DataTable, type SortDirection } from '@/components/ui/DataTable';
import { usePermissions } from '@/hooks/usePermissions';
import { createGrnStockColumns, type MergeInInfo } from './GrnStockColumns';
import { GrnStockStatusTabs } from './GrnStockStatusTabs';

interface GrnStockTableSectionProps {
  currentFacilityName: string;
  loading: boolean;
  searchTerm: string;
  onSearchChange: (val: string) => void;
  statusFilter: '' | GrnStatus;
  onStatusChange: (status: '' | GrnStatus) => void;
  onResetFilters: () => void;
  tabCounts: { all: number; open: number; closed: number };
  pagedGrns: Grn[];
  filteredCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  mergeInMap: Map<string, MergeInInfo>;
  onOpenMovement: (grn: Grn) => void;
  onOpenMerge: (grn: Grn) => void;
  sortBy?: string;
  sortDirection?: SortDirection;
  onSortChange?: (sortKey: string, direction: SortDirection) => void;
}

export function GrnStockTableSection({
  currentFacilityName,
  loading,
  searchTerm,
  onSearchChange,
  statusFilter,
  onStatusChange,
  onResetFilters,
  tabCounts,
  pagedGrns,
  filteredCount,
  page,
  pageSize,
  totalPages,
  onPageChange,
  mergeInMap,
  onOpenMovement,
  onOpenMerge,
  sortBy,
  sortDirection,
  onSortChange,
}: GrnStockTableSectionProps) {
  const canMerge = usePermissions().hasPermission('grn:correct');
  const columns = useMemo(
    () =>
      createGrnStockColumns({
        onOpenMovement,
        onMerge: onOpenMerge,
        mergeInMap,
        canMerge,
      }),
    [onOpenMovement, onOpenMerge, mergeInMap, canMerge],
  );

  return (
    <>
      <GrnStockStatusTabs
        statusFilter={statusFilter}
        onStatusChange={onStatusChange}
        counts={tabCounts}
      />
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={onSearchChange}
        searchPlaceholder="Search GRN #, Customer, Commodity..."
        searchAriaLabel="Search GRN Stock"
        searchInputId="grn-stock-search-input"
        onReset={onResetFilters}
        hasActiveFilters={Boolean(searchTerm || statusFilter)}
      />
      <DataTable
        columns={columns}
        rows={pagedGrns}
        rowKey={(row) => row.id}
        caption={`GRN Stock for ${currentFacilityName}`}
        loading={loading}
        loadingLabel="Loading GRN stock..."
        emptyMessage={
          searchTerm || statusFilter
            ? 'No GRN stock matches the current search filters.'
            : `No GRNs recorded for ${currentFacilityName} yet.`
        }
        pagination={{
          page,
          pageSize,
          totalPages,
          totalRecords: filteredCount,
          onPageChange,
        }}
        sortBy={sortBy}
        sortDirection={sortDirection}
        onSortChange={onSortChange}
        onRowClick={onOpenMovement}
      />
    </>
  );
}
