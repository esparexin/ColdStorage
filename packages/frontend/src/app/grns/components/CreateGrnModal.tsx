'use client';

import React, { useState } from 'react';
import type { Commodity, Customer, Grn } from '@cold-storage/contracts';
import { Button, ConfirmDialog, Modal } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { BondLoanSection } from './BondLoanSection';
import { CreateGrnBasicSection } from './CreateGrnBasicSection';
import { CreateGrnQuantitySection } from './CreateGrnQuantitySection';
import { TransportLogisticsSection } from './TransportLogisticsSection';
import { useCustomerCombobox } from '../hooks/useCustomerCombobox';
import { useCreateGrnForm } from '../hooks/useCreateGrnForm';
import { CustomerFormModal } from '../../customers/components/CustomerFormModal';
import { CommodityFormModal } from '../../commodities/components/CommodityFormModal';
import styles from '../page.module.css';

export interface CreateGrnModalProps {
  facilityId: string;
  customers: Customer[];
  commodities: Commodity[];
  onClose: () => void;
  onSuccess: (savedGrn: Grn) => void;
  onCustomerAdded?: () => void;
  onCommodityAdded?: () => void;
  mode?: 'create' | 'edit';
  initialGrn?: Grn | null;
  movementGuard?: { hasMovement: boolean; hasActiveIssued: boolean } | null;
}

export function CreateGrnModal({
  facilityId, customers, commodities, onClose, onSuccess, onCustomerAdded, onCommodityAdded,
  mode = 'create', initialGrn = null, movementGuard = null,
}: CreateGrnModalProps) {
  const isEdit = mode === 'edit' && Boolean(initialGrn);
  const isClosed = initialGrn?.status === 'CLOSED';
  const hasMovement = Boolean(movementGuard?.hasMovement || isClosed || (initialGrn && (initialGrn.netDeliveredBags ?? 0) > 0));
  const structuralLocked = isEdit && (isClosed || hasMovement);
  const guardMessage = isClosed
    ? `Cannot correct GRN '${initialGrn?.grnNumber}': it is CLOSED and its stock has been fully delivered.`
    : isEdit && (initialGrn?.netDeliveredBags ?? 0) > 0
    ? `Partially delivered (${initialGrn?.netDeliveredBags} bags delivered). Customer, date, commodity and bag count are locked to preserve ledger integrity. Chamber, marks, vehicle, and remarks may be edited.`
    : isEdit && hasMovement
    ? `Stock has moved against this GRN. Core identity fields are locked. Chamber, marks, vehicle, and remarks may be edited.`
    : null;

  const form = useCreateGrnForm(
    facilityId, customers, commodities, onSuccess, mode, initialGrn, structuralLocked,
    isClosed ? 'closed' : hasMovement ? 'locked' : null,
  );
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [isAddingCommodity, setIsAddingCommodity] = useState(false);

  const selectedCommodity: Commodity | null =
    commodities.find((c) => c.id === form.createCommodityId) ??
    (form.createCommodityId ? { id: form.createCommodityId, name: 'Commodity', isActive: true, isHamaliApplicable: false, hamaliRate: 0, seasonDuration: 'Seasonal' } : null);

  const customerBox = useCustomerCombobox(
    customers, form.createCustomerId, form.setCreateCustomerId, () => setIsAddingCustomer(true),
  );

  const { attemptExit, isConfirmOpen, confirmExit, cancelExit } = useUnsavedChanges(form.isDirty && !form.submitting);
  const handleAttemptClose = () => attemptExit(onClose);

  return (
    <>
    <Modal
      isOpen onClose={handleAttemptClose}
      title={isEdit && initialGrn ? `Edit GRN: ${initialGrn.grnNumber}` : 'Inward of Goods'}
      subtitle={isEdit && initialGrn ? `Customer: ${initialGrn.customerName} • Receipt #${initialGrn.inwardReceiptNumber}` : undefined}
      size="lg"
      footer={
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          <Button variant="outline" size="sm" onClick={handleAttemptClose} disabled={form.submitting}>Cancel</Button>
          <Button
            id="submit-create-grn-btn" form="create-grn-form" type="submit" variant="primary" size="sm"
            disabled={form.submitting || isClosed || (!isEdit && form.isGrnInvalid)} isLoading={form.submitting}
          >
            {isEdit ? 'Save Changes' : 'Create Inward of Goods'}
          </Button>
        </div>
      }
    >
      <form id="create-grn-form" noValidate onSubmit={form.handleSubmit} className={`${styles.modalForm} ${styles.formSections}`}>
        {form.modalError && <Banner message={form.modalError} id="grn-modal-error" />}
        {guardMessage && <Banner message={guardMessage} id="grn-guard-banner" />}

        <CreateGrnBasicSection
          isEdit={isEdit} isClosed={isClosed} structuralLocked={structuralLocked}
          createDate={form.createDate} onDateChange={form.setCreateDate}
          customerBox={customerBox} customerId={form.createCustomerId} customers={customers}
          customerError={form.fieldErrors.customer} onAddCustomer={() => setIsAddingCustomer(true)}
          commodityId={form.createCommodityId} commodities={commodities}
          onCommodityChange={form.setCreateCommodityId} commodityError={form.fieldErrors.commodity}
          onAddCommodity={() => setIsAddingCommodity(true)}
          grnNumber={form.createGrnNumber} onGrnNumberChange={form.setCreateGrnNumber}
          onGrnBlur={form.handleGrnBlur} grnNumberError={form.fieldErrors.grnNumber}
          lastCreatedGrn={form.lastCreatedGrn} suggestedGrnNumber={form.suggestedGrnNumber}
          chamber={form.createChamber} onChamberChange={form.setCreateChamber}
          chamberError={form.fieldErrors.chamber}
        />

        <CreateGrnQuantitySection
          structuralLocked={structuralLocked}
          bags={form.createBags} onBagsChange={form.handleBagsChange} bagsError={form.fieldErrors.bags}
          rentType={form.createRentType} onRentTypeChange={form.handleRentTypeChange}
          selectedCommodity={selectedCommodity}
          hybrid={isEdit ? undefined : form.createBagType === 'Hybrid'}
          onHybridChange={v => form.handleBagTypeChange(v ? 'Hybrid' : '')}
          rate={form.hybridRate} onRateChange={form.setHybridRate}
        />

        <TransportLogisticsSection
          grnNumber={form.createGrnNumber}
          vehicleNumber={form.createVehicleNumber} onVehicleNumberChange={form.setCreateVehicleNumber}
          vehicleError={form.fieldErrors.vehicleNumber}
          partyMark={form.createPartyMark} onPartyMarkChange={form.setCreatePartyMark}
          partyMarkError={form.fieldErrors.partyMark}
          remarks={form.createRemarks} onRemarksChange={form.setCreateRemarks}
        />
        {!isEdit && (
          <BondLoanSection
            isBondForLoan={form.isBondForLoan} onIsBondForLoanChange={form.setIsBondForLoan}
            grnNumber={form.createGrnNumber}
            loanStatus={form.loanStatus} onLoanStatusChange={form.setLoanStatus}
          />
        )}
      </form>
    </Modal>
    <ConfirmDialog
      isOpen={isConfirmOpen} title="Unsaved Changes"
      message="You have entered information that has not been saved. Are you sure you want to exit?"
      cancelLabel="Stay" confirmLabel="Exit" onCancel={cancelExit} onConfirm={confirmExit}
    />
    {isAddingCustomer && <CustomerFormModal customer={null} selectedFacilityId={facilityId} existingCustomers={customers} onClose={() => setIsAddingCustomer(false)} onSuccess={() => { setIsAddingCustomer(false); onCustomerAdded?.(); }} />}
    {isAddingCommodity && <CommodityFormModal onClose={() => setIsAddingCommodity(false)} onSuccess={() => { setIsAddingCommodity(false); onCommodityAdded?.(); }} />}
    </>
  );
}
