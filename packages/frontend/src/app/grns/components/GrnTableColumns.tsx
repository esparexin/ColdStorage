import type { Grn } from '@cold-storage/contracts';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { formatDisplayDate } from '@/lib/date-format';
import { extractMergedDate } from './grnMergedDate.helper';
import { GrnLifecycleStatusCell } from './GrnLifecycleStatusCell';
import { GrnRowActions } from './GrnRowActions';
import { GrnBagsCell, GrnBalanceCell, GrnLoanStatusCell, GrnNumberCell } from './GrnTableCells';
import { RentTermsCell } from './RentTermsCell';
import styles from './GrnTable.module.css';

export interface CreateGrnTableColumnsParams {
  isMergedTab?: boolean;
  canPrint: boolean;
  canCorrect?: boolean;
  canCreateChallan?: boolean;
  canInternalMove?: boolean;
  printingId: string | null;
  onSelectGrn: (grn: Grn) => void;
  onCorrectGrn?: (grn: Grn) => void;
  onCreateChallan?: (grn: Grn) => void;
  onInternalMove?: (grn: Grn) => void;
  onSortGrn?: (grn: Grn) => void;
  onPrint: (type: 'grn' | 'receipt', grnId: string) => void;
}

export function createGrnTableColumns({
  isMergedTab = false,
  canPrint,
  canCorrect = false,
  canCreateChallan = false,
  canInternalMove = false,
  printingId,
  onSelectGrn,
  onCorrectGrn,
  onCreateChallan,
  onInternalMove,
  onSortGrn,
  onPrint,
}: CreateGrnTableColumnsParams): DataTableColumn<Grn>[] {
  return [
    {
      key: 'date',
      header: 'Inward Date',
      sortable: true,
      sortType: 'date',
      sortAccessor: (row) => row.date,
      render: (row) => <span className={styles.dateCell}>{formatDisplayDate(row.date)}</span>,
    },
    {
      key: 'grnNumber',
      header: 'GRN #',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.grnNumber,
      render: (row) => <GrnNumberCell row={row} />,
    },
    {
      key: 'customerName',
      header: 'Customer',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.customerName,
      render: (row) => <span className={styles.customerCell}>{row.customerName}</span>,
    },
    {
      key: 'commodityName',
      header: 'Commodity',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.commodityName,
      render: (row) => <span className={styles.commodityName}>{row.commodityName}</span>,
    },
    {
      key: 'bags',
      header: 'Inward Bags',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => row.bags,
      render: (row) => <GrnBagsCell row={row} />,
    },
    {
      key: 'balance',
      header: 'Balance',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => row.closingBags ?? 0,
      render: (row) => <GrnBalanceCell row={row} />,
    },
    {
      key: 'rent',
      header: 'Rent Terms',
      render: (row) => <RentTermsCell row={row} />,
    },
    {
      key: 'loanStatus',
      header: 'Loan Status',
      align: 'center',
      render: (row) => <GrnLoanStatusCell row={row} />,
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (row) => <GrnLifecycleStatusCell row={row} />,
    },
    ...(isMergedTab
      ? [
          {
            key: 'mergedDate',
            header: 'Merged Date',
            align: 'center' as const,
            sortable: true,
            sortType: 'date' as const,
            sortAccessor: (row: Grn) => extractMergedDate(row.remarks),
            render: (row: Grn) => (
              <span className={styles.dateCell}>{formatDisplayDate(extractMergedDate(row.remarks))}</span>
            ),
          },
        ]
      : []),
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <GrnRowActions
          row={row}
          canCorrect={canCorrect}
          canCreateChallan={canCreateChallan}
          canInternalMove={canInternalMove}
          canPrint={canPrint}
          printingId={printingId}
          onSelectGrn={onSelectGrn}
          onCorrectGrn={onCorrectGrn}
          onCreateChallan={onCreateChallan}
          onInternalMove={onInternalMove}
          onSortGrn={onSortGrn}
          onPrint={onPrint}
        />
      ),
    },
  ];
}
