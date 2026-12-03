'use client';

import React from 'react';
import type { Commodity, CommodityRate } from '@cold-storage/contracts';
import { FeedbackStates, FilterToolbar } from '@/components/ui';
import {
  EMPTY_MESSAGES,
  ERROR_TITLES,
  LOADING_LABELS,
  noMatchMessage,
} from '@/components/ui/stateCopy';
import { CommodityTable } from './CommodityTable';

interface CommodityListSectionProps {
  commodities: Commodity[];
  filteredCount: number;
  ratesMap: Record<string, CommodityRate[]>;
  ratesLoading: boolean;
  loading: boolean;
  error: string | null;
  searchTerm: string;
  onSearchChange: (value: string) => void;
  canManage: boolean;
  togglingId: string | null;
  page: number;
  pageSize: number;
  totalPages: number;
  totalCommodities: number;
  onPageChange: (page: number) => void;
  onRetry: () => void;
  onCreate: () => void;
  onEdit: (commodity: Commodity) => void;
  onToggleActive: (commodity: Commodity) => void;
  onRequestDeactivate: (commodity: Commodity) => void;
  onManageRates: (commodity: Commodity) => void;
}

export function CommodityListSection({
  commodities,
  filteredCount,
  ratesMap,
  ratesLoading,
  loading,
  error,
  searchTerm,
  onSearchChange,
  canManage,
  togglingId,
  page,
  pageSize,
  totalPages,
  totalCommodities,
  onPageChange,
  onRetry,
  onCreate,
  onEdit,
  onToggleActive,
  onRequestDeactivate,
  onManageRates,
}: CommodityListSectionProps) {
  return (
    <>
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={onSearchChange}
        searchPlaceholder="Search by commodity name…"
        searchAriaLabel="Search commodities"
        onReset={() => onSearchChange('')}
        hasActiveFilters={Boolean(searchTerm)}
      />

      {loading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.commodities} />
      ) : error ? (
        <FeedbackStates.Error
          title={ERROR_TITLES.commodities}
          message={error}
          onRetry={onRetry}
        />
      ) : filteredCount === 0 ? (
        searchTerm ? (
          <FeedbackStates.Empty message={noMatchMessage('commodities', searchTerm)} />
        ) : (
          <FeedbackStates.Empty
            message={EMPTY_MESSAGES.commoditiesEmpty}
            action={
              canManage
                ? {
                    id: 'empty-add-commodity-btn',
                    label: '+ Add Commodity',
                    onClick: onCreate,
                  }
                : undefined
            }
          />
        )
      ) : (
        <CommodityTable
          commodities={commodities}
          ratesMap={ratesMap}
          ratesLoading={ratesLoading}
          canManage={canManage}
          togglingId={togglingId}
          page={page}
          pageSize={pageSize}
          totalPages={totalPages}
          totalCommodities={totalCommodities}
          onPageChange={onPageChange}
          onToggleActive={onToggleActive}
          onRequestDeactivate={onRequestDeactivate}
          onManageRates={onManageRates}
          onEdit={onEdit}
        />
      )}
    </>
  );
}
