import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import type { RentDeliveryBill, RentSummaryDto } from '@cold-storage/contracts';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import { getRentRowStatusBadge, type RentBillTableRow } from '../hooks/rentTableRows.helper';
import {
  RentAccountingCell,
  RentActionsCell,
  RentCustomerCell,
  RentGrnCell,
  RentStructureCell,
} from './RentTableCells';
import styles from '../page.module.css';

export interface CreateRentColumnsParams {
  canCollect: boolean;
  onOpenCollect: (acc: RentSummaryDto, del?: RentDeliveryBill | null) => void;
  onOpenHistory: (acc: RentSummaryDto, deliveryId?: string) => void;
}

export function createRentColumns({
  canCollect,
  onOpenCollect,
  onOpenHistory,
}: CreateRentColumnsParams): DataTableColumn<RentBillTableRow>[] {
  return [
    {
      key: 'customer',
      header: 'Customer',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.customerName,
      render: (row) => <RentCustomerCell row={row} />,
    },
    {
      key: 'grnNumber',
      header: 'GRN # / Inward',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.grnNumber,
      render: (row) => <RentGrnCell row={row} />,
    },
    {
      key: 'structure',
      header: 'Rent Structure',
      render: (row) => <RentStructureCell row={row} />,
    },
    {
      key: 'rentGeneratedDate',
      header: 'Rent Generated Date',
      sortable: true,
      sortType: 'date',
      sortAccessor: (row) => (row.date ? new Date(row.date).getTime() : 0),
      render: (row) => (
        <span className={styles.tableSubtext}>
          {formatDisplayDate(row.date, { fallback: '—' })}
        </span>
      ),
    },
    {
      key: 'accounting',
      header: 'Paid / Due',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => row.remainingBalance,
      render: (row) => <RentAccountingCell row={row} />,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.paymentStatus,
      render: (row) => {
        const { label, variant, isSettled } = getRentRowStatusBadge(row);
        const Icon = isSettled ? CheckCircle2 : Clock;
        return (
          <Badge variant={variant} icon={<Icon size={12} aria-hidden="true" />}>
            {label}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <RentActionsCell
          row={row}
          canCollect={canCollect}
          onOpenCollect={onOpenCollect}
          onOpenHistory={onOpenHistory}
        />
      ),
    },
  ];
}
