'use client';

import React from 'react';
import type { Customer } from '@cold-storage/contracts';
import { FeedbackStates, FilterToolbar } from '@/components/ui';
import {
  EMPTY_MESSAGES,
  ERROR_TITLES,
  LOADING_LABELS,
  noMatchMessage,
} from '@/components/ui/stateCopy';
import { CustomerTable } from './CustomerTable';

interface CustomerListSectionProps {
  customers: Customer[];
  filteredCount: number;
  loading: boolean;
  error: string | null;
  searchTerm: string;
  onSearchChange: (value: string) => void;
  canManage: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  totalCustomers: number;
  onPageChange: (page: number) => void;
  onRetry: () => void;
  onCreate: () => void;
  onEdit: (customer: Customer) => void;
}

export function CustomerListSection({
  customers,
  filteredCount,
  loading,
  error,
  searchTerm,
  onSearchChange,
  canManage,
  page,
  pageSize,
  totalPages,
  totalCustomers,
  onPageChange,
  onRetry,
  onCreate,
  onEdit,
}: CustomerListSectionProps) {
  return (
    <>
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={onSearchChange}
        searchPlaceholder="Search by name…"
        searchAriaLabel="Search customers"
        onReset={() => onSearchChange('')}
        hasActiveFilters={Boolean(searchTerm)}
      />

      {loading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.customers} />
      ) : error ? (
        <FeedbackStates.Error
          title={ERROR_TITLES.customers}
          message={error}
          onRetry={onRetry}
        />
      ) : filteredCount === 0 ? (
        searchTerm ? (
          <FeedbackStates.Empty message={noMatchMessage('customers', searchTerm)} />
        ) : (
          <FeedbackStates.Empty
            message={EMPTY_MESSAGES.customersEmpty}
            action={
              canManage
                ? {
                    id: 'empty-add-customer-btn',
                    label: '+ Add Customer',
                    onClick: onCreate,
                  }
                : undefined
            }
          />
        )
      ) : (
        <CustomerTable
          customers={customers}
          canManage={canManage}
          page={page}
          pageSize={pageSize}
          totalPages={totalPages}
          totalCustomers={totalCustomers}
          onPageChange={onPageChange}
          onEdit={onEdit}
        />
      )}
    </>
  );
}
