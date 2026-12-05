'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { Plus } from 'lucide-react';
import { type Customer } from '@cold-storage/contracts';
import { Button, PageHeader } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useFacility } from '@/context/FacilityContext';
import { CustomerListSection } from './components/CustomerListSection';
import { useCustomersData } from './hooks/useCustomersData';
import styles from './page.module.css';

const CustomerFormModal = dynamic(() => import('./components/CustomerFormModal').then((m) => m.CustomerFormModal), { ssr: false });

export default function CustomersPage() {
  const { hasPermission } = usePermissions();
  const { selectedFacilityId } = useFacility();
  const data = useCustomersData();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const canManage = hasPermission('customer:manage');

  const openCreateModal = () => {
    setEditingCustomer(null);
    setIsModalOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingCustomer(null);
  };

  return (
    <div className={styles.page}>
      <PageHeader
        title="Customers"
        actions={
          canManage ? (
            <Button
              id="add-customer-btn"
              variant="primary"
              onClick={openCreateModal}
              leftIcon={<Plus size={16} aria-hidden="true" />}
            >
              Add Customer
            </Button>
          ) : undefined
        }
      />

      <CustomerListSection
        customers={data.customers}
        filteredCount={data.filteredCustomers.length}
        loading={data.loading}
        error={data.error}
        searchTerm={data.searchTerm}
        onSearchChange={data.setSearchTerm}
        canManage={canManage}
        page={data.page}
        pageSize={data.pageSize}
        totalPages={data.totalPages}
        totalCustomers={data.totalCustomers}
        onPageChange={data.setPage}
        onRetry={() => void data.fetchCustomers()}
        onCreate={openCreateModal}
        onEdit={openEditModal}
      />

      {isModalOpen && (
        <CustomerFormModal
          customer={editingCustomer}
          selectedFacilityId={selectedFacilityId}
          existingCustomers={data.allCustomers}
          onClose={closeModal}
          onSuccess={() => {
            closeModal();
            void data.fetchCustomers();
          }}
        />
      )}
    </div>
  );
}
