import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Grn } from '@cold-storage/contracts';
import {
  consumeOpenCreateGrnEvent,
  consumePendingOpenCreateGrn,
  OPEN_CREATE_GRN_EVENT,
} from '@/components/layout/appHeaderQuickActions.helper';
import { PRINT_MESSAGES } from '@/components/ui/stateCopy';
import { useFacility } from '@/context/FacilityContext';
import { usePermissions } from '@/hooks/usePermissions';
import { printHtmlDocument } from '@/lib/print-document';
import type { GrnPageModalsProps } from '../components/GrnPageModals';
import { useGrns } from './useGrns';

type GrnActionModal = { kind: 'loan' | 'correct' | 'movement' | 'sort'; grn: Grn } | null;

export function useGrnPageController() {
  const { hasPermission } = usePermissions();
  const router = useRouter();
  const { selectedFacilityId, availableFacilities } = useFacility();
  const grnData = useGrns(selectedFacilityId, availableFacilities);
  const [selectedGrn, setSelectedGrn] = useState<Grn | null>(null);
  const [actionModal, setActionModal] = useState<GrnActionModal>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [pendingGrnId, setPendingGrnId] = useState<string | null>(null);

  const canCreate = hasPermission('grn:create');
  const canPrint = hasPermission('document:print');
  const canCorrect = hasPermission('grn:correct');
  const canCreateChallan = hasPermission('delivery:create');
  const initialSearchRef = useRef(grnData.searchTerm);
  const { setSearchTerm } = grnData;

  useEffect(() => {
    const onSelect = (e: Event) => {
      const detail = (e as CustomEvent<Grn>).detail;
      if (detail) setSelectedGrn(detail);
    };
    const onOpenCreate = (e: Event) => {
      consumeOpenCreateGrnEvent(e);
      if (canCreate) setIsCreateOpen(true);
    };
    window.addEventListener('select-grn', onSelect);
    window.addEventListener(OPEN_CREATE_GRN_EVENT, onOpenCreate);
    const params = new URLSearchParams(window.location.search);
    if (canCreate && (params.get('action') === 'create' || consumePendingOpenCreateGrn())) {
      setIsCreateOpen(true);
    }
    const searchParam = params.get('search')?.trim();
    if (searchParam && searchParam !== initialSearchRef.current) setSearchTerm(searchParam);
    const targetGrnId = params.get('selectedGrnId');
    if (targetGrnId) setPendingGrnId(targetGrnId);
    return () => {
      window.removeEventListener('select-grn', onSelect);
      window.removeEventListener(OPEN_CREATE_GRN_EVENT, onOpenCreate);
    };
  }, [canCreate, setSearchTerm]);

  useEffect(() => {
    const match = pendingGrnId ? grnData.grns.find((g) => g.id === pendingGrnId) : undefined;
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

  const openModal = (kind: NonNullable<GrnActionModal>['kind']) => (grn: Grn) => {
    setSelectedGrn(null);
    setActionModal({ kind, grn });
  };
  const closeModal = () => setActionModal(null);
  const finish = (close: () => void) => (updatedGrn: Grn) => {
    close();
    void grnData.fetchGrns();
    setSelectedGrn(updatedGrn);
  };
  const onCreateChallan = (grn: Grn) => {
    setSelectedGrn(null);
    router.push(`/deliveries?tab=issue&grnId=${encodeURIComponent(grn.id)}`);
  };
  const onCorrectGrn = openModal('correct');
  const onInternalMove = openModal('movement');
  const onSortGrn = openModal('sort');
  const modalOf = (kind: NonNullable<GrnActionModal>['kind']) => (actionModal?.kind === kind ? actionModal.grn : null);
  const finishAction = finish(closeModal);

  const modalsProps: GrnPageModalsProps = {
    selectedFacilityId, selectedGrn, isCreateOpen, canPrint, canCorrect, canCreateChallan, printingId,
    loanModalGrn: modalOf('loan'), correctModalGrn: modalOf('correct'),
    internalMovementGrn: modalOf('movement'), sortModalGrn: modalOf('sort'),
    canInternalMove: canCorrect, canManageLoan: canCreate,
    customers: grnData.customers, commodities: grnData.commodities, allGrns: grnData.grns,
    onCloseDetail: () => setSelectedGrn(null), onCloseLoanModal: closeModal, onCloseCorrectModal: closeModal,
    onCloseInternalMovementModal: closeModal, onCloseSortModal: closeModal,
    onCloseCreateModal: () => setIsCreateOpen(false), onPrint: handlePrint,
    onManageLoan: openModal('loan'), onCorrect: onCorrectGrn, onCreateChallan,
    onInternalMove, onSortGrn, onLoanStatusUpdated: finish(() => {}), onGrnCorrected: finishAction,
    onInternalMovementSuccess: finishAction, onSortSuccess: finishAction,
    onCustomerAdded: () => void grnData.fetchLookups(), onCommodityAdded: () => void grnData.fetchLookups(),
    onCreateSuccess: finish(() => setIsCreateOpen(false)),
  };

  return {
    selectedFacilityId, grnData, printError, printingId, canCreate, canPrint, canCorrect, canCreateChallan,
    onNavigateMerge: () => router.push('/grns/merge'), onOpenCreate: () => setIsCreateOpen(true),
    onSelectGrn: setSelectedGrn, onCorrectGrn, onCreateChallan, onInternalMove, onSortGrn,
    onPrint: handlePrint, modalsProps,
  };
}
