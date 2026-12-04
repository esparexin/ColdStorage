'use client';

import React from 'react';
import { Eye, Plus } from 'lucide-react';
import type { RentDeliveryBill, RentSummaryDto } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import {
  formatAgreedRates,
  formatRentStructure,
  parseOwnershipTransferDisplayInfo,
} from '../hooks/rentDisplay.helper';
import type { RentBillTableRow } from '../hooks/rentTableRows.helper';
import styles from '../page.module.css';

export function RentCustomerCell({ row }: { row: RentBillTableRow }) {
  const transferInfo = parseOwnershipTransferDisplayInfo(row.remarks);
  return (
    <div className={styles.tableCustomer}>
      <span className={styles.tableCustomerName}>{row.customerName}</span>
      {transferInfo?.isTransferred && (
        <span
          style={{
            fontSize: 'var(--text-xs)',
            color: transferInfo.hasCarriedDebt ? 'var(--color-warning-text)' : 'var(--color-text-secondary)',
            fontWeight: 'var(--font-medium)',
          }}
          title={transferInfo.fromParty ? `Transferred from ${transferInfo.fromParty}` : 'Transferred ownership'}
        >
          👤 Transferred {transferInfo.fromParty ? `(from ${transferInfo.fromParty})` : ''}
        </span>
      )}
    </div>
  );
}

export function RentGrnCell({ row }: { row: RentBillTableRow }) {
  const isMergedSource = Boolean(row.mergedIntoGrnNumber || row.mergedIntoGrnId);
  const isMergedTarget = Boolean(
    row.mergedConsignment?.isMergedTarget ?? (row.remarks && row.remarks.includes('[MERGE RECEIVED')),
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span className={styles.tableMono}>{row.grnNumber}</span>
      <span className={styles.tableSubtext}>{formatDisplayDate(row.inwardDate)}</span>
      {row.challanNumber && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-primary-text)', fontWeight: 'var(--font-medium)' }}>
          {row.deliveryId?.startsWith('del-rpk-old-') ? `Old-Bags Bill - ${row.challanNumber}`
            : row.deliveryId?.startsWith('del-rpk-') ? `Repacking - ${row.challanNumber}`
            : row.deliveryId?.startsWith('del-mrg-') ? `Merge Settlement - ${row.challanNumber}`
            : row.deliveryId?.startsWith('del-trf-') ? `Transfer Settlement - ${row.challanNumber}`
            : `OutWard - ${row.challanNumber}${row.gpNumber ? ` (${row.gpNumber})` : ''}`}
        </span>
      )}
      {isMergedSource && row.mergedIntoGrnNumber && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-primary-text)', fontWeight: 'var(--font-medium)' }}>
          GRN merge out - Into #{row.mergedIntoGrnNumber}
        </span>
      )}
      {isMergedTarget && !row.challanNumber && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 'var(--font-medium)' }}>
          Merged Consignment
        </span>
      )}
    </div>
  );
}

export function RentStructureCell({ row }: { row: RentBillTableRow }) {
  const agreedRates = formatAgreedRates(row.account);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-0-5)' }}>
      <span style={{ fontSize: 'var(--text-xs)' }}>
        {row.rentType}
        {row.rentType === 'Monthly' && row.account.rentMonths ? ` (${row.account.rentMonths}m)` : ''}
      </span>
      <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)' }}>
        {row.challanNumber ? `₹${row.totalDue.toLocaleString('en-IN')}` : formatRentStructure(row.account)}
      </span>
      {row.challanNumber ? (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {`${row.totalBags} bags (${row.smallBags ?? 0} Small / ${row.bigBags ?? 0} Big)`}
        </span>
      ) : agreedRates ? (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {agreedRates}
        </span>
      ) : null}
    </div>
  );
}

export function RentAccountingCell({ row }: { row: RentBillTableRow }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 'var(--space-0-5)' }}>
      <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: 'var(--color-success-text)' }}>
        Paid: ₹{row.totalPaid.toLocaleString('en-IN')}
      </span>
      <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--font-semibold)', color: row.remainingBalance > 0 ? 'var(--color-warning-text)' : 'var(--color-text-muted)' }}>
        Due: ₹{row.remainingBalance.toLocaleString('en-IN')}
      </span>
    </div>
  );
}

export function RentActionsCell({
  row,
  canCollect,
  onOpenCollect,
  onOpenHistory,
}: {
  row: RentBillTableRow;
  canCollect: boolean;
  onOpenCollect: (acc: RentSummaryDto, del?: RentDeliveryBill | null) => void;
  onOpenHistory: (acc: RentSummaryDto, deliveryId?: string) => void;
}) {
  return (
    <div className={styles.actionGroup}>
      {canCollect && row.remainingBalance > 0 && (
        <Button
          variant="primary"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            onOpenCollect(row.account, row.deliveryBill);
          }}
          title="Collect rent payment"
          aria-label={`Collect rent payment for ${row.grnNumber}`}
          leftIcon={<Plus size={12} aria-hidden="true" />}
        >
          Collect
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          onOpenHistory(row.account, row.deliveryId);
        }}
        title="View payment cash memos history"
        aria-label={`View cash memos history for ${row.grnNumber}`}
        leftIcon={<Eye size={12} aria-hidden="true" />}
      >
        Cash Memos ({row.account.payments.length})
      </Button>
    </div>
  );
}
