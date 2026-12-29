import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Grn } from '@cold-storage/contracts';
import { consumeOpenCreateGrnEvent, OPEN_CREATE_GRN_EVENT } from '@/components/layout/appHeaderQuickActions.helper';
import { PRINT_MESSAGES } from '@/components/ui/stateCopy';
import { useFacility } from '@/context/FacilityContext';
import { usePermissions } from '@/hooks/usePermissions';
import { printHtmlDocument } from '@/lib/print-document';
import type { GrnPageModalsProps } from '../components/GrnPageModals';
import { useGrns } from './useGrns';

export function useGrnPageController() {
  const { hasPermission } = usePermissions();
  const router = useRouter();
  const { selectedFacilityId, availableFacilities } = useFacility();
  const grnData = useGrns(selectedFacilityId, availableFacilities);

  const [selectedGrn, setSelectedGrn] = useState<Grn | null>(null);
  const [loanModalGrn, setLoanModalGrn] = useState<Grn | null>(null);
  const [correctModalGrn, setCorrectModalGrn] = useState<Grn | null>(null);
  const [internalMovementGrn, setInternalMovementGrn] = useState<Grn | null>(null);
  const [sortModalGrn, setSortModalGrn] = useState<Grn | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [pendingGrnId, setPendingGrnId] = useState<string | null>(null);

  const canCreate = hasPermission('grn:create');
  const canPrint = hasPermission('document:print');
  const canManageLoan = hasPermission('grn:create');
  const canCorrect = hasPermission('grn:correct');
  const canCreateChallan = hasPermission('delivery:create');

  useEffect(() => {
    const handleSelectEvent = (e: Event) => {
      const customEvent = e as CustomEvent<Grn>;
      if (customEvent.detail) setSelectedGrn(customEvent.detail);
    };
    const handleOpenCreateEvent = (e: Event) => {
      consumeOpenCreateGrnEvent(e);
      if (canCreate) setIsCreateOpen(true);
    };
    window.addEventListener('select-grn', handleSelectEvent);
    window.addEventListener(OPEN_CREATE_GRN_EVENT, handleOpenCreateEvent);
    return () => {
      window.removeEventListener('select-grn', handleSelectEvent);
      window.removeEventListener(OPEN_CREATE_GRN_EVENT, handleOpenCreateEvent);
    };
  }, [canCreate]);

  const initialSearchRef = useRef(grnData.searchTerm);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'create' && canCreate) setIsCreateOpen(true);
    const searchParam = params.get('search')?.trim();
    if (searchParam && searchParam !== initialSearchRef.current) grnData.setSearchTerm(searchParam);
    const targetGrnId = params.get('selectedGrnId');
    if (targetGrnId) setPendingGrnId(targetGrnId);
  }, [canCreate, grnData.setSearchTerm]);

  useEffect(() => {
    if (!pendingGrnId || grnData.grns.length === 0) return;
    const match = grnData.grns.find((g) => g.id === pendingGrnId);
    if (match) {
      setSelectedGrn(match);
      setPendingGrnId(null);
    }
  }, [pendingGrnId, grnData.grns]);

  const handlePrint = async (type: 'grn' | 'receipt', grnId: string) => {
    if (!selectedFacilityId) return;
    setPrintingId(`${type}-${grnId}`);
    setPrintError(null);
    try {
      await printHtmlDocument({
        url: `/api/facilities/${encodeURIComponent(selectedFacilityId)}/documents/${type}/${encodeURIComponent(grnId)}`,
        popupBlockedMessage: PRINT_MESSAGES.popupBlocked,
        failureMessage: PRINT_MESSAGES.grnFailed,
      });
    } catch (err: unknown) {
      setPrintError(err instanceof Error ? err.message : PRINT_MESSAGES.grnFailed);
    } finally {
      setPrintingId(null);
    }
  };

  const handleCorrectGrn = (grn: Grn) => { setSelectedGrn(null); setCorrectModalGrn(grn); };
  const handleInternalMove = (grn: Grn) => { setSelectedGrn(null); setInternalMovementGrn(grn); };
  const handleSortGrn = (grn: Grn) => { setSelectedGrn(null); setSortModalGrn(grn); };
  const handleCreateChallan = (grn: Grn) => {
    setSelectedGrn(null);
    router.push(`/deliveries?tab=issue&grnId=${encodeURIComponent(grn.id)}`);
  };

  const modalsProps: GrnPageModalsProps = {
    selectedFacilityId, selectedGrn, loanModalGrn, correctModalGrn, internalMovementGrn,
    sortModalGrn, isCreateOpen, canPrint, canCorrect, canCreateChallan,
    canInternalMove: canCorrect, canManageLoan, printingId,
    customers: grnData.customers, commodities: grnData.commodities, allGrns: grnData.grns,
    onCloseDetail: () => setSelectedGrn(null),
    onCloseLoanModal: () => setLoanModalGrn(null),
    onCloseCorrectModal: () => setCorrectModalGrn(null),
    onCloseInternalMovementModal: () => setInternalMovementGrn(null),
    onCloseSortModal: () => setSortModalGrn(null),
    onCloseCreateModal: () => setIsCreateOpen(false),
    onPrint: handlePrint,
    onManageLoan: (grn) => { setSelectedGrn(null); setLoanModalGrn(grn); },
    onCorrect: handleCorrectGrn,
    onCreateChallan: handleCreateChallan,
    onInternalMove: handleInternalMove,
    onSortGrn: handleSortGrn,
    onLoanStatusUpdated: (updatedGrn) => { void grnData.fetchGrns(); setSelectedGrn(updatedGrn); },
    onGrnCorrected: (updatedGrn) => { setCorrectModalGrn(null); void grnData.fetchGrns(); setSelectedGrn(updatedGrn); },
    onInternalMovementSuccess: (updatedGrn) => { setInternalMovementGrn(null); void grnData.fetchGrns(); setSelectedGrn(updatedGrn); },
    onSortSuccess: (updatedGrn) => { setSortModalGrn(null); void grnData.fetchGrns(); setSelectedGrn(updatedGrn); },
    onCustomerAdded: () => void grnData.fetchLookups(),
    onCommodityAdded: () => void grnData.fetchLookups(),
    onCreateSuccess: (newGrn) => { setIsCreateOpen(false); void grnData.fetchGrns(); setSelectedGrn(newGrn); },
  };

  return {
    selectedFacilityId, grnData, printError, printingId,
    canCreate, canPrint, canCorrect, canCreateChallan,
    onNavigateMerge: () => router.push('/grns/merge'),
    onOpenCreate: () => setIsCreateOpen(true),
    onSelectGrn: setSelectedGrn,
    onCorrectGrn: handleCorrectGrn,
    onCreateChallan: handleCreateChallan,
    onInternalMove: handleInternalMove,
    onSortGrn: handleSortGrn,
    onPrint: handlePrint,
    modalsProps,
  };
}
