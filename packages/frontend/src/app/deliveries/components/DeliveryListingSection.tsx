'use client';

import React from 'react';
import type { DeliveryChallan } from '@cold-storage/contracts';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { ERROR_TITLES, LOADING_LABELS, emptyForFacility } from '@/components/ui/stateCopy';
import type { useDeliveries } from '../hooks/useDeliveries';
import { DeliveryFilterToolbar } from './DeliveryFilterToolbar';
import { DeliveryTable } from './DeliveryTable';

interface DeliveryListingSectionProps {
  deliveryData: ReturnType<typeof useDeliveries>;
  canCreate: boolean;
  canPrint: boolean;
  canCollectRent: boolean;
  printingId: string | null;
  filteredEmptyMessage: string;
  onIssueClick: () => void;
  onSelectDelivery: (delivery: DeliveryChallan) => void;
  onPrintChallan: (challanId: string) => void;
  onCollectRent: (delivery: DeliveryChallan) => void;
}

export function DeliveryListingSection({
  deliveryData,
  canCreate,
  canPrint,
  canCollectRent,
  printingId,
  filteredEmptyMessage,
  onIssueClick,
  onSelectDelivery,
  onPrintChallan,
  onCollectRent,
}: DeliveryListingSectionProps) {
  return (
    <>
      <DeliveryFilterToolbar
        searchTerm={deliveryData.searchTerm}
        onSearchChange={deliveryData.setSearchTerm}
        rentStatusFilter={deliveryData.rentStatusFilter}
        onRentStatusChange={deliveryData.setRentStatusFilter}
        onReset={deliveryData.resetFilters}
      />
      {deliveryData.loading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.deliveries} />
      ) : deliveryData.error ? (
        <FeedbackStates.Error
          title={ERROR_TITLES.deliveries}
          message={deliveryData.error}
          onRetry={() => void deliveryData.fetchDeliveries()}
        />
      ) : deliveryData.deliveries.length === 0 &&
        !deliveryData.searchTerm &&
        !deliveryData.rentStatusFilter &&
        (deliveryData.statusTab === 'ACTIVE' || deliveryData.statusTab === '') ? (
        <FeedbackStates.Empty
          message={emptyForFacility(deliveryData.currentFacilityName, 'deliveries')}
          action={canCreate ? { label: '+ Issue Delivery Challan', onClick: onIssueClick, id: 'create-delivery-empty-btn' } : undefined}
        />
      ) : deliveryData.filteredDeliveries.length === 0 ? (
        <FeedbackStates.Empty
          message={filteredEmptyMessage}
          action={{ label: 'Clear Filters', onClick: deliveryData.resetFilters, id: 'clear-delivery-filters-btn' }}
        />
      ) : (
        <DeliveryTable
          deliveries={deliveryData.filteredDeliveries}
          caption={`Delivery Challans for ${deliveryData.currentFacilityName}`}
          canPrint={canPrint}
          canCollectRent={canCollectRent}
          printingId={printingId}
          page={deliveryData.page}
          pageSize={deliveryData.pageSize}
          totalPages={deliveryData.totalPages}
          totalDeliveries={deliveryData.totalDeliveries}
          onPageChange={deliveryData.setPage}
          onSelectDelivery={onSelectDelivery}
          onPrintChallan={onPrintChallan}
          onCollectRent={onCollectRent}
        />
      )}
    </>
  );
}
