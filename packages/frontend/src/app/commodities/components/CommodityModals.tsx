'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { Commodity } from '@cold-storage/contracts';
import { ConfirmDialog } from '@/components/ui';
import type { CommodityModalsState } from '../hooks/useCommodityModals';

const CommodityFormModal = dynamic(() => import('./CommodityFormModal').then((m) => m.CommodityFormModal), { ssr: false });
const CommodityRatesModal = dynamic(() => import('./CommodityRatesModal').then((m) => m.CommodityRatesModal), { ssr: false });

interface CommodityModalsProps {
  modals: CommodityModalsState;
  onRefresh: () => void;
  onToggleActive: (commodity: Commodity) => Promise<void>;
}

export function CommodityModals({ modals, onRefresh, onToggleActive }: CommodityModalsProps) {
  const {
    isModalOpen,
    editingCommodity,
    closeModal,
    ratesCommodity,
    setRatesCommodity,
    deactivatingCommodity,
    setDeactivatingCommodity,
    isDeactivating,
    setIsDeactivating,
  } = modals;

  return (
    <>
      {isModalOpen && (
        <CommodityFormModal
          commodity={editingCommodity}
          onClose={closeModal}
          onSuccess={() => {
            closeModal();
            onRefresh();
          }}
        />
      )}

      {ratesCommodity && (
        <CommodityRatesModal
          commodity={ratesCommodity}
          onClose={() => setRatesCommodity(null)}
          onSaved={() => {
            setRatesCommodity(null);
            onRefresh();
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(deactivatingCommodity)}
        title="Deactivate Commodity"
        confirmLabel="Deactivate"
        cancelLabel="Cancel"
        isBusy={isDeactivating}
        onCancel={() => setDeactivatingCommodity(null)}
        onConfirm={async () => {
          if (!deactivatingCommodity) return;
          setIsDeactivating(true);
          try {
            await onToggleActive(deactivatingCommodity);
          } finally {
            setIsDeactivating(false);
            setDeactivatingCommodity(null);
          }
        }}
        message={
          <>
            Are you sure you want to deactivate <strong>{deactivatingCommodity?.name}</strong>?
            Existing inward receipts, stock ledger records, and rent billing history will be
            safely preserved, but this commodity cannot be selected for new inward receipts. You can
            reactivate it at any time.
          </>
        }
      />
    </>
  );
}
