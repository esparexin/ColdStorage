'use client';

import React from 'react';
import { Plus } from 'lucide-react';
import { Button, PageHeader } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { CommodityListSection } from './components/CommodityListSection';
import { CommodityModals } from './components/CommodityModals';
import { useCommodities } from './hooks/useCommodities';
import { useCommodityModals } from './hooks/useCommodityModals';
import styles from './page.module.css';

export default function CommoditiesPage() {
  const { hasPermission } = usePermissions();
  const data = useCommodities();
  const modals = useCommodityModals();
  const canManage = hasPermission('commodity:manage');

  return (
    <div className={styles.page}>
      <PageHeader
        title="Commodities"
        actions={
          canManage ? (
            <Button
              id="add-commodity-btn"
              variant="primary"
              onClick={modals.openCreateModal}
              leftIcon={<Plus size={16} aria-hidden="true" />}
            >
              Add Commodity
            </Button>
          ) : undefined
        }
      />

      <CommodityListSection
        commodities={data.commodities}
        filteredCount={data.filteredCommodities.length}
        ratesMap={data.ratesMap}
        ratesLoading={data.ratesLoading}
        loading={data.loading}
        error={data.error}
        searchTerm={data.searchTerm}
        onSearchChange={data.setSearchTerm}
        canManage={canManage}
        togglingId={data.togglingId}
        page={data.page}
        pageSize={data.pageSize}
        totalPages={data.totalPages}
        totalCommodities={data.totalCommodities}
        onPageChange={data.setPage}
        onRetry={() => void data.fetchCommodities()}
        onCreate={modals.openCreateModal}
        onEdit={modals.openEditModal}
        onToggleActive={data.handleToggleActive}
        onRequestDeactivate={modals.setDeactivatingCommodity}
        onManageRates={modals.setRatesCommodity}
      />

      <CommodityModals
        modals={modals}
        onRefresh={() => void data.fetchCommodities()}
        onToggleActive={data.handleToggleActive}
      />
    </div>
  );
}
