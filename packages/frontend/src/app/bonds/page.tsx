'use client';

import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { FilterToolbar, PageHeader } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { DataTable } from '@/components/ui/DataTable';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { useFacility } from '@/context/FacilityContext';
import { createBondsColumns } from './components/BondsColumns';
import { BOND_STATUS_OPTIONS, type BondStatusFilter } from './hooks/bondsFilter.helper';
import { useBonds } from './hooks/useBonds';
import styles from './page.module.css';

const BondDetailsModal = dynamic(() => import('./components/BondDetailsModal').then((m) => m.BondDetailsModal), { ssr: false });

export default function BondsPage() {
  const { selectedFacilityId, availableFacilities } = useFacility();
  const bonds = useBonds(selectedFacilityId);

  const currentFacilityName =
    availableFacilities.find((f) => f.id === selectedFacilityId)?.name || 'Cold Storage Facility';

  // Bond details render from the already-loaded list entity, so opening a bond needs no
  // extra round-trip. Movement history is a GRN Stock concern and is not fetched here.
  const columns = useMemo(
    () => createBondsColumns({ onOpenDetail: bonds.setSelectedGrn }),
    [bonds.setSelectedGrn],
  );

  return (
    <div className={styles.page}>
      <PageHeader
        title="Bonds"
        subtitle={`Bond / Lien details by customer and GRN (${currentFacilityName})`}
      />

      {bonds.error && <Banner message={bonds.error} id="bonds-error" />}

      {!selectedFacilityId ? (
        <FeedbackStates.Empty message="Please select a facility from the header to view Bonds." />
      ) : (
        <>
          <FilterToolbar
            searchValue={bonds.searchTerm}
            onSearchChange={bonds.setSearchTerm}
            searchPlaceholder="Search GRN #, Customer, Lien Holder, Reference..."
            searchAriaLabel="Search Bonds"
            searchInputId="bonds-search-input"
            selects={[
              {
                id: 'bonds-status-filter',
                ariaLabel: 'Filter by Bond Status',
                value: bonds.statusFilter,
                onChange: (v) => bonds.setStatusFilter(v as BondStatusFilter),
                options: BOND_STATUS_OPTIONS,
              },
            ]}
            onReset={bonds.resetFilters}
            hasActiveFilters={Boolean(bonds.searchTerm || bonds.statusFilter)}
          />

          <DataTable
            columns={columns}
            rows={bonds.pagedGrns}
            rowKey={(row) => row.id}
            caption={`Bond / Lien Details for ${currentFacilityName}`}
            loading={bonds.loading}
            loadingLabel="Loading bonds..."
            emptyMessage={
              bonds.searchTerm || bonds.statusFilter
                ? 'No bonds match the current search filters.'
                : `No bond GRNs recorded for ${currentFacilityName} yet.`
            }
            pagination={{
              page: bonds.page,
              pageSize: bonds.pageSize,
              totalPages: bonds.totalPages,
              totalRecords: bonds.totalBonds,
              onPageChange: bonds.setPage,
            }}
            sortBy={bonds.sortBy}
            sortDirection={bonds.sortDir}
            onSortChange={bonds.onSortChange}
            onRowClick={bonds.setSelectedGrn}
          />
        </>
      )}

      {bonds.selectedGrn && (
        <BondDetailsModal selectedGrn={bonds.selectedGrn} onClose={() => bonds.setSelectedGrn(null)} />
      )}
    </div>
  );
}
