'use client';

import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { Banner } from '@/components/ui/Banner';
import { EMPTY_MESSAGES } from '@/components/ui/stateCopy';
import { DeliveryListingSection } from './components/DeliveryListingSection';
import { DeliveryPageModals } from './components/DeliveryPageModals';
import { DeliveryStatusTabs } from './components/DeliveryStatusTabs';
import { IssueDeliveryChallanPanel } from './components/IssueDeliveryChallanPanel';
import { useDeliveriesPageController } from './hooks/useDeliveriesPageController';
import styles from './page.module.css';

export default function DeliveriesPage() {
  const ctrl = useDeliveriesPageController();
  const { selectedFacilityId, deliveryData } = ctrl;

  return (
    <div className={styles.page}>
      {ctrl.printError && <Banner message={ctrl.printError} />}

      <div className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>Outward Deliveries</h1>
        </div>
        {ctrl.initialGrnId && (
          <Button id="back-to-grns-header-btn" variant="ghost" size="sm" onClick={ctrl.handleBackToGrns} leftIcon={<ArrowLeft size={16} aria-hidden="true" />}>
            Back to Inward of Goods
          </Button>
        )}
      </div>

      {!selectedFacilityId ? (
        <FeedbackStates.Empty message={EMPTY_MESSAGES.noFacilityDeliveries} />
      ) : (
        <>
          <DeliveryStatusTabs activeView={ctrl.activeView} currentTab={deliveryData.statusTab} onSelectTab={ctrl.handleSelectTab} canCreate={ctrl.canCreate} />
          {ctrl.activeView === 'issue' ? (
            <IssueDeliveryChallanPanel
              facilityId={selectedFacilityId} initialGrnId={ctrl.initialGrnId}
              onCancel={() => ctrl.handleViewChange('listing')} onClearInitialGrn={ctrl.clearInitialGrn}
              onBackToGrn={ctrl.initialGrnId ? ctrl.handleBackToGrns : undefined}
              onSuccess={(newDelivery) => {
                ctrl.clearInitialGrn(); ctrl.handleViewChange('listing'); void deliveryData.fetchDeliveries();
                if (newDelivery.rentCharge && newDelivery.rentCharge > 0 && ctrl.canCollectRent) ctrl.setRentPromptDelivery(newDelivery);
                else ctrl.setSelectedDelivery(newDelivery);
              }}
              onPayRent={ctrl.setRentPayAccount} rentPaidTick={ctrl.rentPaidTick} canPayRent={ctrl.canCollectRent}
              onClearLoan={ctrl.setLoanClearGrn} loanClearedTick={ctrl.loanClearedTick} canClearLoan={ctrl.canUpdateLoan}
            />
          ) : (
            <DeliveryListingSection
              deliveryData={deliveryData} canCreate={ctrl.canCreate} canPrint={ctrl.canPrint}
              canCollectRent={ctrl.canCollectRent} printingId={ctrl.printingId}
              filteredEmptyMessage={ctrl.getFilteredEmptyMessage()}
              onIssueClick={() => ctrl.handleViewChange('issue')}
              onSelectDelivery={ctrl.setSelectedDelivery}
              onPrintChallan={ctrl.handlePrintChallan}
              onCollectRent={ctrl.handleCollectRent}
            />
          )}
        </>
      )}

      <DeliveryPageModals
        selectedFacilityId={selectedFacilityId} selectedDelivery={ctrl.selectedDelivery} loanClearGrn={ctrl.loanClearGrn}
        rentPayAccount={ctrl.rentPayAccount} rentPayDelivery={ctrl.rentPayDelivery} canPrint={ctrl.canPrint} printingId={ctrl.printingId}
        onCloseDetail={() => ctrl.setSelectedDelivery(null)} onCloseLoanClear={() => ctrl.setLoanClearGrn(null)}
        onLoanCleared={ctrl.handleLoanClearedFromDelivery}
        onCloseRentPay={() => {
          ctrl.setRentPayAccount(null);
          ctrl.setRentPayDelivery(null);
        }}
        onRentPaid={ctrl.handleRentPaidFromDelivery} onPrintChallan={ctrl.handlePrintChallan}
        rentPromptDelivery={ctrl.rentPromptDelivery}
        onConfirmRentPrompt={(del) => { ctrl.setRentPromptDelivery(null); void ctrl.handleCollectRent(del); }}
        onCancelRentPrompt={() => { const del = ctrl.rentPromptDelivery; ctrl.setRentPromptDelivery(null); if (del) ctrl.setSelectedDelivery(del); }}
      />
    </div>
  );
}
