'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { RentSummaryDto } from '@cold-storage/contracts';
import { Badge, Button, DataTable, type DataTableColumn } from '@/components/ui';
import type { RentCalculationRow } from '../hooks/rentBillingCharges.helper';
import styles from '../page.module.css';

const calculationColumns: DataTableColumn<RentCalculationRow>[] = [
  {
    key: 'dates',
    header: 'Rent Dates',
    render: (r) => <span style={{ fontWeight: 'var(--font-medium)' }}>{r.dates}</span>,
  },
  {
    key: 'details',
    header: 'Rent Details',
    render: (r) => <span style={{ color: 'var(--color-text-secondary)' }}>{r.details}</span>,
  },
  {
    key: 'amount',
    header: 'Amount',
    align: 'right',
    render: (r) => (
      <span style={{ fontWeight: 'var(--font-semibold)', fontVariantNumeric: 'tabular-nums' }}>
        ₹{r.amount.toLocaleString('en-IN')}
      </span>
    ),
  },
];

interface RentStorageBreakdownViewProps {
  rentType: RentSummaryDto['rentType'];
  rows: RentCalculationRow[];
  storageRentTotal: number;
}

export function RentStorageBreakdownView({
  rentType,
  rows,
  storageRentTotal,
}: RentStorageBreakdownViewProps) {
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(true);

  return (
    <div className={styles.billingSection}>
      <div className={styles.billingHeader}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <span className={styles.billingTitle}>Rent Calculation Breakdown</span>
          <Badge variant="neutral">{rentType}</Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setIsBreakdownOpen((prev) => !prev)}
          aria-expanded={isBreakdownOpen}
          leftIcon={
            isBreakdownOpen ? (
              <ChevronUp size={14} aria-hidden="true" />
            ) : (
              <ChevronDown size={14} aria-hidden="true" />
            )
          }
        >
          {isBreakdownOpen ? 'Hide Breakdown' : 'View Breakdown'}
        </Button>
      </div>

      {isBreakdownOpen && (
        <DataTable<RentCalculationRow>
          columns={calculationColumns}
          rows={rows}
          rowKey={(r) => r.id}
          caption="Itemized storage rent and extensions calculation"
        />
      )}

      <div className={styles.billingTotalRow}>
        <span className={styles.billingTotalLabel}>Total Rent Payable</span>
        <span className={styles.billingTotalAmount}>
          ₹{storageRentTotal.toLocaleString('en-IN')}
        </span>
      </div>
    </div>
  );
}
