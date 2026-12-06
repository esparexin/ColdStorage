'use client';

import React from 'react';
import type { Grn } from '@cold-storage/contracts';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { ERROR_TITLES, LOADING_LABELS, emptyForFacility } from '@/components/ui/stateCopy';
import type { useGrns } from '../hooks/useGrns';
import { GrnFilterToolbar } from './GrnFilterToolbar';
import { GrnStatusTabs } from './GrnStatusTabs';
import { GrnTable } from './GrnTable';

interface GrnListSectionProps {
  grnData: ReturnType<typeof useGrns>;
  canCreate: boolean;
  canPrint: boolean;
  canCorrect: boolean;
  canCreateChallan: boolean;
  printingId: string | null;
  onOpenCreate: () => void;
  onSelectGrn: (grn: Grn) => void;
  onCorrectGrn: (grn: Grn) => void;
  onCreateChallan: (grn: Grn) => void;
  onInternalMove: (grn: Grn) => void;
  onSortGrn: (grn: Grn) => void;
  onPrint: (type: 'grn' | 'receipt', grnId: string) => void;
}

export function GrnListSection({
  grnData, canCreate, canPrint, canCorrect, canCreateChallan, printingId,
  onOpenCreate, onSelectGrn, onCorrectGrn, onCreateChallan, onInternalMove, onSortGrn, onPrint,
}: GrnListSectionProps) {
  return (
    <>
      <GrnStatusTabs
        currentTab={grnData.statusFilter}
        onTabChange={grnData.setStatusFilter}
        counts={grnData.tabCounts}
      />

      <GrnFilterToolbar
        searchTerm={grnData.searchTerm}
        onSearchChange={grnData.setSearchTerm}
        statusFilter={grnData.statusFilter}
        customerFilter={grnData.customerFilter}
        onCustomerChange={grnData.setCustomerFilter}
        commodityFilter={grnData.commodityFilter}
        onCommodityChange={grnData.setCommodityFilter}
        customers={grnData.customers}
        commodities={grnData.commodities}
        onReset={grnData.resetFilters}
      />

      {grnData.loading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.grns} />
      ) : grnData.error ? (
        <FeedbackStates.Error
          title={ERROR_TITLES.grns}
          message={grnData.error}
          onRetry={() => void grnData.fetchGrns()}
        />
      ) : grnData.filteredGrns.length === 0 ? (
        <FeedbackStates.Empty
          message={
            grnData.searchTerm
              ? `No Inward of Goods matching "${grnData.searchTerm}".`
              : grnData.statusFilter || grnData.customerFilter || grnData.commodityFilter
                ? `No Inward of Goods found matching the selected filters${grnData.statusFilter ? ` (${grnData.statusFilter.replace('_', ' ')})` : ''}.`
                : emptyForFacility(grnData.currentFacilityName, 'grns')
          }
          action={
            !grnData.searchTerm && !grnData.statusFilter && !grnData.customerFilter && !grnData.commodityFilter && canCreate
              ? { label: '+ Create Inward of Goods', onClick: onOpenCreate, id: 'create-grn-empty-btn' }
              : undefined
          }
        />
      ) : (
        <GrnTable
          grns={grnData.filteredGrns}
          caption={`Inward of Goods for ${grnData.currentFacilityName}`}
          isMergedTab={grnData.statusFilter === 'MERGED'}
          canPrint={canPrint}
          canCorrect={canCorrect}
          canCreateChallan={canCreateChallan}
          canInternalMove={canCorrect}
          printingId={printingId}
          page={grnData.page}
          pageSize={grnData.pageSize}
          totalPages={grnData.totalPages}
          totalGrns={grnData.totalGrns}
          onPageChange={grnData.setPage}
          onSelectGrn={onSelectGrn}
          onCorrectGrn={onCorrectGrn}
          onCreateChallan={onCreateChallan}
          onInternalMove={onInternalMove}
          onSortGrn={onSortGrn}
          onPrint={onPrint}
          sortBy={grnData.sortBy}
          sortDirection={grnData.sortDir}
          onSortChange={grnData.onSortChange}
        />
      )}
    </>
  );
}
