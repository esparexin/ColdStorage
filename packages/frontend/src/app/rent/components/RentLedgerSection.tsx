'use client';

import React, { useMemo } from 'react';
import type { RentDeliveryBill, RentSummaryDto } from '@cold-storage/contracts';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { ERROR_TITLES, LOADING_LABELS, emptyForFacility } from '@/components/ui/stateCopy';
import { computeRentTabCounts } from '../hooks/rentFilter.helper';
import type { useRentData } from '../hooks/useRentData';
import { RentFilterToolbar } from './RentFilterToolbar';
import { RentKpiCards } from './RentKpiCards';
import { RentStatusTabs } from './RentStatusTabs';
import { RentTable } from './RentTable';

interface RentLedgerSectionProps {
  rent: ReturnType<typeof useRentData>;
  canCollect: boolean;
  onOpenCollect: (acc: RentSummaryDto, del?: RentDeliveryBill | null) => void;
  onOpenHistory: (acc: RentSummaryDto, deliveryId?: string) => void;
}

export function RentLedgerSection({
  rent,
  canCollect,
  onOpenCollect,
  onOpenHistory,
}: RentLedgerSectionProps) {
  const tabCounts = useMemo(() => computeRentTabCounts(rent.allBillRows), [rent.allBillRows]);
  const hasActiveFilters = Boolean(rent.searchTerm || rent.statusFilter || rent.typeFilter);

  return (
    <>
      <RentKpiCards metrics={rent.metrics} />
      <RentStatusTabs
        statusFilter={rent.statusFilter}
        onStatusChange={(status) => {
          rent.setStatusFilter(status);
          rent.setPage(1);
        }}
        counts={tabCounts}
      />
      <RentFilterToolbar
        searchTerm={rent.searchTerm}
        onSearchChange={rent.setSearchTerm}
        statusFilter={rent.statusFilter}
        typeFilter={rent.typeFilter}
        onTypeChange={rent.setTypeFilter}
        onReset={() => {
          rent.setStatusFilter('');
          rent.setTypeFilter('');
          rent.setSearchTerm('');
        }}
      />
      {rent.loading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.rent} />
      ) : rent.error ? (
        <FeedbackStates.Error
          title={ERROR_TITLES.rent}
          message={rent.error}
          onRetry={() => void rent.fetchRentAccounts()}
        />
      ) : rent.rentSummaries.length === 0 ? (
        <FeedbackStates.Empty message={emptyForFacility(rent.currentFacilityName, 'rent')} />
      ) : rent.pagedBillRows.length === 0 ? (
        <FeedbackStates.Empty
          message={
            hasActiveFilters
              ? 'No rent accounts matching the selected filter criteria.'
              : 'No rent accounts available.'
          }
        />
      ) : (
        <RentTable
          rows={rent.pagedBillRows}
          canCollect={canCollect}
          page={rent.page}
          pageSize={rent.pageSize}
          totalPages={rent.totalPages}
          totalAccounts={rent.totalRecords}
          onPageChange={rent.setPage}
          onOpenCollect={onOpenCollect}
          onOpenHistory={onOpenHistory}
        />
      )}
    </>
  );
}
