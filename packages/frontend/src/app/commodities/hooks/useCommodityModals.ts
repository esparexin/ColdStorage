'use client';

import { useCallback, useState } from 'react';
import type { Commodity } from '@cold-storage/contracts';

export function useCommodityModals() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCommodity, setEditingCommodity] = useState<Commodity | null>(null);
  const [ratesCommodity, setRatesCommodity] = useState<Commodity | null>(null);
  const [deactivatingCommodity, setDeactivatingCommodity] = useState<Commodity | null>(null);
  const [isDeactivating, setIsDeactivating] = useState(false);

  const openCreateModal = useCallback(() => {
    setEditingCommodity(null);
    setIsModalOpen(true);
  }, []);

  const openEditModal = useCallback((commodity: Commodity) => {
    setEditingCommodity(commodity);
    setIsModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
    setEditingCommodity(null);
  }, []);

  return {
    isModalOpen,
    editingCommodity,
    ratesCommodity,
    setRatesCommodity,
    deactivatingCommodity,
    setDeactivatingCommodity,
    isDeactivating,
    setIsDeactivating,
    openCreateModal,
    openEditModal,
    closeModal,
  };
}

export type CommodityModalsState = ReturnType<typeof useCommodityModals>;
