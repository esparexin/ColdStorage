'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { Commodity, Customer, Grn } from '@cold-storage/contracts';
import { useGrnCorrectionGuard } from '../hooks/useGrnCorrectionGuard';

const CreateGrnModal = dynamic(() => import('./CreateGrnModal').then((m) => m.CreateGrnModal), { ssr: false });
const GrnDetailModal = dynamic(() => import('./GrnDetailModal').then((m) => m.GrnDetailModal), { ssr: false });
const GrnSortingModal = dynamic(() => import('./GrnSortingModal').then((m) => m.GrnSortingModal), { ssr: false });
const InternalMovementModal = dynamic(() => import('./InternalMovementModal').then((m) => m.InternalMovementModal), { ssr: false });
const UpdateLoanStatusModal = dynamic(() => import('./UpdateLoanStatusModal').then((m) => m.UpdateLoanStatusModal), { ssr: false });

export interface GrnPageModalsProps {
  selectedFacilityId: string | null;
  selectedGrn: Grn | null;
  loanModalGrn: Grn | null;
  correctModalGrn: Grn | null;
  internalMovementGrn: Grn | null;
  sortModalGrn?: Grn | null;
  isCreateOpen: boolean;
  canPrint: boolean;
  canCorrect: boolean;
  canCreateChallan: boolean;
  canInternalMove: boolean;
  canManageLoan: boolean;
  printingId: string | null;
  customers: Customer[];
  commodities: Commodity[];
  allGrns: Grn[];
  onCloseDetail: () => void;
  onCloseLoanModal: () => void;
  onCloseCorrectModal: () => void;
  onCloseInternalMovementModal: () => void;
  onCloseSortModal?: () => void;
  onCloseCreateModal: () => void;
  onPrint: (type: 'grn' | 'receipt', grnId: string) => void;
  onManageLoan: (grn: Grn) => void;
  onCorrect: (grn: Grn) => void;
  onCreateChallan: (grn: Grn) => void;
  onInternalMove: (grn: Grn) => void;
  onSortGrn?: (grn: Grn) => void;
  onLoanStatusUpdated: (updatedGrn: Grn) => void;
  onGrnCorrected: (updatedGrn: Grn) => void;
  onInternalMovementSuccess: (updatedGrn: Grn) => void;
  onSortSuccess?: (updatedGrn: Grn) => void;
  onCustomerAdded: () => void;
  onCommodityAdded: () => void;
  onCreateSuccess: (newGrn: Grn) => void;
}

export function GrnPageModals(props: GrnPageModalsProps) {
  const {
    selectedFacilityId, selectedGrn, loanModalGrn, correctModalGrn, internalMovementGrn,
    sortModalGrn, isCreateOpen, canPrint, canCorrect, canCreateChallan, canInternalMove,
    canManageLoan, printingId, customers, commodities, allGrns,
  } = props;
  const correctionGuard = useGrnCorrectionGuard(correctModalGrn, selectedFacilityId);

  return (
    <>
      {selectedGrn && (
        <GrnDetailModal
          grn={selectedGrn}
          allGrns={allGrns}
          onClose={props.onCloseDetail} onRenewed={props.canManageLoan ? props.onGrnCorrected : undefined}
          canPrint={canPrint}
          canCorrect={canCorrect}
          canCreateChallan={canCreateChallan}
          canInternalMove={canInternalMove}
          printingId={printingId}
          onPrint={props.onPrint}
          onManageLoan={canManageLoan ? props.onManageLoan : undefined}
          onCorrect={canCorrect ? props.onCorrect : undefined}
          onCreateChallan={canCreateChallan ? props.onCreateChallan : undefined}
          onInternalMove={canInternalMove ? props.onInternalMove : undefined}
          onSortGrn={canCorrect ? props.onSortGrn : undefined}
        />
      )}

      {internalMovementGrn && selectedFacilityId && (
        <InternalMovementModal
          grn={internalMovementGrn}
          facilityId={selectedFacilityId}
          customers={customers}
          commodities={commodities}
          onClose={props.onCloseInternalMovementModal}
          onSuccess={props.onInternalMovementSuccess}
          onCustomerAdded={props.onCustomerAdded}
        />
      )}

      {sortModalGrn && selectedFacilityId && (
        <GrnSortingModal
          facilityId={selectedFacilityId}
          grn={sortModalGrn}
          commodities={commodities}
          isOpen={Boolean(sortModalGrn)}
          onClose={props.onCloseSortModal ?? (() => {})}
          onSuccess={props.onSortSuccess ?? (() => {})}
        />
      )}

      {correctModalGrn && selectedFacilityId && (
        <CreateGrnModal
          facilityId={selectedFacilityId}
          customers={customers}
          commodities={commodities}
          mode="edit"
          initialGrn={correctModalGrn}
          movementGuard={correctionGuard}
          onClose={props.onCloseCorrectModal}
          onSuccess={props.onGrnCorrected}
        />
      )}

      {loanModalGrn && selectedFacilityId && (
        <UpdateLoanStatusModal
          grn={loanModalGrn}
          facilityId={selectedFacilityId}
          onClose={props.onCloseLoanModal}
          onSuccess={props.onLoanStatusUpdated}
        />
      )}

      {isCreateOpen && selectedFacilityId && (
        <CreateGrnModal
          facilityId={selectedFacilityId}
          customers={customers}
          commodities={commodities}
          onClose={props.onCloseCreateModal}
          onCustomerAdded={props.onCustomerAdded}
          onCommodityAdded={props.onCommodityAdded}
          onSuccess={props.onCreateSuccess}
        />
      )}
    </>
  );
}
