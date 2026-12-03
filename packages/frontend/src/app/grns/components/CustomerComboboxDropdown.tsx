'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import type { Customer } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import type { useCustomerCombobox } from '../hooks/useCustomerCombobox';
import styles from './CustomerCombobox.module.css';

interface CustomerComboboxDropdownProps {
  dropdownId: string;
  customerBox: ReturnType<typeof useCustomerCombobox>;
  customerId: string;
  customers: Customer[];
  term: string;
  emptyPrompt: string;
  isLoading: boolean;
  loadingText: string;
  onAddCustomer?: () => void;
}

export function CustomerComboboxDropdown({
  dropdownId,
  customerBox,
  customerId,
  customers,
  term,
  emptyPrompt,
  isLoading,
  loadingText,
  onAddCustomer,
}: CustomerComboboxDropdownProps) {
  return (
    <div id={dropdownId} className={styles.comboboxDropdown} role="listbox">
      {isLoading ? (
        <div className={styles.comboboxPrompt} role="status">
          <Loader2 size={14} className={styles.spinner} aria-hidden="true" />
          <span>{loadingText}</span>
        </div>
      ) : customers.length === 0 ? (
        <div className={styles.comboboxEmpty} role="status">
          <span>No customers registered yet.</span>
          {onAddCustomer && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onMouseDown={(e) => {
                e.preventDefault();
                customerBox.requestAdd();
              }}
            >
              + Add Customer
            </Button>
          )}
        </div>
      ) : !term && customerBox.matches.length === 0 ? (
        <div className={styles.comboboxPrompt} role="status">
          <span>{emptyPrompt}</span>
        </div>
      ) : customerBox.matches.length > 0 ? (
        customerBox.matches.map((c, idx) => (
          <div
            key={c.id}
            role="option"
            aria-selected={c.id === customerId}
            className={`${styles.comboboxOption} ${
              customerBox.highlightIdx === idx ? styles.comboboxOptionActive : ''
            } ${c.id === customerId ? styles.comboboxOptionSelected : ''}`}
            onMouseDown={() => customerBox.choose(c.id)}
          >
            <span className={styles.comboboxOptionName}>{c.name}</span>
          </div>
        ))
      ) : (
        <div className={styles.comboboxEmpty} role="status">
          <span>No customers found matching &ldquo;{customerBox.query}&rdquo;</span>
          {onAddCustomer && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onMouseDown={(e) => {
                e.preventDefault();
                customerBox.requestAdd();
              }}
            >
              + Add Customer
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
