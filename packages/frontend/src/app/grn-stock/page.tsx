'use client';

import React, { useCallback } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { Grn } from '@cold-storage/contracts';
import { Banner } from '@/components/ui/Banner';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { ACCESS_MESSAGES, ERROR_TITLES } from '@/components/ui/stateCopy';
import { useFacility } from '@/context/FacilityContext';
import { usePermissions } from '@/hooks/usePermissions';
import { GrnStockTableSection } from './components/GrnStockTableSection';
import { useGrnMovementHistory } from './hooks/useGrnMovementHistory';
import { useGrnStock } from './hooks/useGrnStock';
import styles from './page.module.css';

const GrnStockMovementModal = dynamic(() => import('./components/GrnStockMovementModal').then((m) => m.GrnStockMovementModal), { ssr: false });

export default function GrnStockPage() {
  const router = useRouter();
  const { selectedFacilityId, availableFacilities } = useFacility();
  const { hasPermission } = usePermissions();
  const canViewGrnStock = hasPermission('grn:view');

  const stock = useGrnStock({ selectedFacilityId, canViewGrnStock });
  const movement = useGrnMovementHistory(selectedFacilityId);

  const handleOpenMerge = useCallback(
    (grn: Grn) => router.push(`/grns/merge?sourceId=${encodeURIComponent(grn.id)}`),
    [router],
  );
  const handleOpenMovement = useCallback(
    (grn: Grn) => void movement.openMovement(grn),
    [movement.openMovement],
  );

  const currentFacilityName =
    availableFacilities.find((f) => f.id === selectedFacilityId)?.name || 'Cold Storage Facility';

  if (!canViewGrnStock) {
    return (
      <div className={styles.page}>
        <FeedbackStates.Error title={ERROR_TITLES.accessRestricted} message={ACCESS_MESSAGES.grnStock} />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>GRN Stock</h1>
          <span className={styles.pageSubtitle}>
            Customer bag stock and outward movement by GRN ({currentFacilityName})
          </span>
        </div>
      </div>

      {stock.error && <Banner message={stock.error} id="grn-stock-error" />}

      {!selectedFacilityId ? (
        <FeedbackStates.Empty message="Please select a facility from the header to view GRN Stock." />
      ) : (
        <GrnStockTableSection
          currentFacilityName={currentFacilityName}
          loading={stock.loading}
          searchTerm={stock.searchTerm}
          onSearchChange={stock.setSearchTerm}
          statusFilter={stock.statusFilter}
          onStatusChange={stock.setStatusFilter}
          onResetFilters={() => { stock.setSearchTerm(''); stock.setStatusFilter(''); stock.setPage(1); }}
          tabCounts={stock.tabCounts}
          pagedGrns={stock.pagedGrns}
          filteredCount={stock.filteredCount}
          page={stock.page}
          pageSize={stock.pageSize}
          totalPages={stock.totalPages}
          onPageChange={stock.setPage}
          mergeInMap={stock.mergeInMap}
          sortBy={stock.sortBy}
          sortDirection={stock.sortDir}
          onSortChange={stock.onSortChange}
          onOpenMovement={handleOpenMovement}
          onOpenMerge={handleOpenMerge}
        />
      )}

      {movement.selectedGrn && (
        <GrnStockMovementModal
          selectedGrn={movement.selectedGrn}
          history={movement.history}
          loadingLedger={movement.loadingLedger}
          ledgerError={movement.ledgerError}
          onClose={movement.closeMovement}
          onRetry={() => void movement.openMovement(movement.selectedGrn!)}
        />
      )}
    </div>
  );
}
