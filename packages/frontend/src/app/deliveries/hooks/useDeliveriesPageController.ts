'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { type DeliveryChallan, type Grn, type RentSummaryDto } from '@cold-storage/contracts';
import { PRINT_MESSAGES } from '@/components/ui/stateCopy';
import { usePermissions } from '@/hooks/usePermissions';
import { useFacility } from '@/context/FacilityContext';
import { printHtmlDocument } from '@/lib/print-document';
import { requestWithAuth } from '@/lib/api-client';
import {
  getFilteredDeliveryEmptyMessage,
  resolveDeliveryTabSlug,
  type DeliveryViewTab,
} from './deliveryTabPersistence.helper';
import { useDeliveries } from './useDeliveries';

export function useDeliveriesPageController() {
  const router = useRouter();
  const { hasPermission } = usePermissions();
  const { selectedFacilityId, availableFacilities } = useFacility();
  const deliveryData = useDeliveries(selectedFacilityId, availableFacilities);

  const [activeView, setActiveView] = useState<DeliveryViewTab>('listing');
  const [selectedDelivery, setSelectedDelivery] = useState<DeliveryChallan | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [rentPayAccount, setRentPayAccount] = useState<RentSummaryDto | null>(null);
  const [rentPayDelivery, setRentPayDelivery] = useState<DeliveryChallan | null>(null);
  const [rentPaidTick, setRentPaidTick] = useState(0);
  const [loanClearGrn, setLoanClearGrn] = useState<Grn | null>(null);
  const [loanClearedTick, setLoanClearedTick] = useState(0);
  const [initialGrnId, setInitialGrnId] = useState<string | undefined>(undefined);
  const [rentPromptDelivery, setRentPromptDelivery] = useState<DeliveryChallan | null>(null);

  const syncTabUrl = (tab: string) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState({}, '', url.toString());
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleSwitchTab = (e: Event) => {
      if ((e as CustomEvent<string>).detail === 'issue') {
        setActiveView('issue');
        syncTabUrl('issue');
      }
    };
    window.addEventListener('switch-delivery-tab', handleSwitchTab);
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'create' || params.get('tab')?.toLowerCase() === 'issue') setActiveView('issue');
    const grnId = params.get('grnId');
    if (grnId && /^[A-Za-z0-9_-]{1,128}$/.test(grnId)) setInitialGrnId(grnId);
    return () => window.removeEventListener('switch-delivery-tab', handleSwitchTab);
  }, []);

  const clearInitialGrn = () => {
    setInitialGrnId(undefined);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('grnId');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const handleBackToGrns = () => {
    clearInitialGrn();
    if (typeof window !== 'undefined' && window.history.length > 1) router.back();
    else router.push('/grns');
  };

  const handleViewChange = (view: DeliveryViewTab) => {
    if (view !== 'issue') clearInitialGrn();
    setActiveView(view);
    syncTabUrl(view === 'issue' ? 'issue' : resolveDeliveryTabSlug(deliveryData.statusTab));
  };

  const handleSelectTab = (tab: '' | 'ACTIVE' | 'DUE' | 'CLOSED' | 'ISSUE') => {
    if (tab === 'ISSUE') handleViewChange('issue');
    else {
      setActiveView('listing');
      deliveryData.setStatusTab(tab);
      syncTabUrl(resolveDeliveryTabSlug(tab));
    }
  };

  const handleRentPaidFromDelivery = () => {
    setRentPayAccount(null);
    setRentPayDelivery(null);
    setRentPaidTick((t) => t + 1);
    void deliveryData.fetchDeliveries();
  };

  const handleLoanClearedFromDelivery = () => {
    setLoanClearGrn(null);
    setLoanClearedTick((t) => t + 1);
    void deliveryData.fetchDeliveries();
  };

  const handleCollectRent = async (delivery: DeliveryChallan) => {
    if (!selectedFacilityId) return;
    try {
      const res = await requestWithAuth(`/api/facilities/${encodeURIComponent(selectedFacilityId)}/rent/grn/${encodeURIComponent(delivery.grnId)}`);
      if (!res.ok) throw new Error('Failed to load rent details for this GRN');
      setRentPayDelivery(delivery);
      setRentPayAccount(await res.json());
    } catch (err: unknown) {
      setPrintError(err instanceof Error ? err.message : 'Failed to load rent details');
    }
  };

  const handlePrintChallan = async (challanId: string) => {
    if (!selectedFacilityId) return;
    setPrintingId(challanId);
    setPrintError(null);
    try {
      await printHtmlDocument({
        url: `/api/facilities/${encodeURIComponent(selectedFacilityId)}/documents/challan/${encodeURIComponent(challanId)}`,
        popupBlockedMessage: PRINT_MESSAGES.popupBlocked,
        failureMessage: PRINT_MESSAGES.challanFailed,
      });
    } catch (err: unknown) {
      setPrintError(err instanceof Error ? err.message : PRINT_MESSAGES.challanFailed);
    } finally {
      setPrintingId(null);
    }
  };

  return {
    selectedFacilityId, deliveryData, activeView, selectedDelivery, setSelectedDelivery, printingId, printError,
    rentPayAccount, setRentPayAccount, rentPayDelivery, setRentPayDelivery, rentPaidTick,
    loanClearGrn, setLoanClearGrn, loanClearedTick, initialGrnId, rentPromptDelivery, setRentPromptDelivery,
    canCreate: hasPermission('delivery:create'), canPrint: hasPermission('document:print'),
    canCollectRent: hasPermission('rent:collect'), canUpdateLoan: hasPermission('grn:create'),
    clearInitialGrn, handleBackToGrns, handleViewChange, handleSelectTab,
    handleRentPaidFromDelivery, handleLoanClearedFromDelivery, handleCollectRent, handlePrintChallan,
    getFilteredEmptyMessage: () => getFilteredDeliveryEmptyMessage(deliveryData.searchTerm, deliveryData.statusTab),
  };
}
