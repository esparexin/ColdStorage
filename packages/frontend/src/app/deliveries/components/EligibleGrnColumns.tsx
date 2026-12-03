import React from 'react';
import { formatDisplayBagType, type Grn } from '@cold-storage/contracts';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { Badge, Button } from '@/components/ui';
import {
  formatGrnDate,
  getAvailableStockBags,
  getEligibleGrnActionMeta,
  getEligibleGrnMarks,
  parseMergedSourceGrns,
} from '../hooks/eligibleGrn.helper';
import styles from './EligibleGrnSection.module.css';

export { formatGrnDate };

export interface CreateEligibleGrnColumnsParams {
  onSelectGrn: (grnId: string) => void;
}

export function createEligibleGrnColumns({
  onSelectGrn,
}: CreateEligibleGrnColumnsParams): DataTableColumn<Grn>[] {
  return [
    {
      key: 'grnNumber',
      header: 'GRN',
      sortable: true,
      sortType: 'text',
      sortAccessor: (row) => row.grnNumber,
      render: (row) => {
        const mergedFrom = parseMergedSourceGrns(row.remarks);
        return (
          <div className={styles.grnCell}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
              <span className={styles.grnNumber}>{row.grnNumber}</span>
              {mergedFrom && <Badge variant="primary">Merged (from {mergedFrom})</Badge>}
            </div>
            {row.loanStatus === 'TAKEN' && (
              <Badge variant="danger" icon={<span aria-hidden="true">🔒</span>}>Loan Hold</Badge>
            )}
          </div>
        );
      },
    },
    {
      key: 'date',
      header: 'Inward Date',
      sortable: true,
      sortType: 'date',
      sortAccessor: (row) => row.date,
      render: (row) => <span className={styles.dateCell}>{formatGrnDate(row.date)}</span>,
    },
    {
      key: 'customerName', header: 'Customer', sortable: true, sortType: 'text',
      sortAccessor: (row) => row.customerName,
      render: (row) => <span className={styles.customerName}>{row.customerName}</span>,
    },
    {
      key: 'commodityName', header: 'Commodity', sortable: true, sortType: 'text',
      sortAccessor: (row) => row.commodityName,
      render: (row) => <span className={styles.commodityName}>{row.commodityName}</span>,
    },
    {
      key: 'chamber', header: 'Chamber', sortable: true, sortType: 'text',
      sortAccessor: (row) => row.chamber,
      render: (row) => <span className={styles.chamberCell}>Ch {row.chamber}</span>,
    },
    {
      key: 'rentType', header: 'Rent Type',
      render: (row) => <div className={styles.rentTypeGroup}><Badge variant="neutral">{row.rentType}</Badge></div>,
    },
    {
      key: 'mark',
      header: 'Mark',
      render: (row) => {
        const { primaryMark, partyMarkSub } = getEligibleGrnMarks(row);
        return (
          <div className={styles.markCell}>
            <span className={styles.storageMark}>{primaryMark}</span>
            {partyMarkSub && <span className={styles.partyMarkSub}>Party: {partyMarkSub}</span>}
          </div>
        );
      },
    },
    {
      key: 'availableStock',
      header: 'Available Stock',
      align: 'right',
      sortable: true,
      sortType: 'number',
      sortAccessor: (row) => getAvailableStockBags(row),
      render: (row) => {
        const availableBags = getAvailableStockBags(row);
        return (
          <div className={styles.stockCell}>
            <span className={styles.stockQuantity}>{availableBags.toLocaleString('en-IN')} bags</span>
            {row.bagType && (
              <span className={styles.bagTypeSub}>
                {formatDisplayBagType({
                  bagType: row.bagType,
                  smallBags: row.smallBags,
                  bigBags: row.bigBags,
                  isCompositionVerified: row.isCompositionVerified,
                })}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) => {
        const action = getEligibleGrnActionMeta(row);
        return (
          <div className={styles.actionsCell}>
            <Button
              id={`outward-grn-select-${row.id}`}
              type="button"
              variant={action.isLoanHold ? 'danger' : 'primary'}
              size="sm"
              disabled={action.isDisabled}
              onClick={(e) => {
                e.stopPropagation();
                if (!action.isDisabled) onSelectGrn(row.id);
              }}
              aria-label={action.ariaLabel}
            >
              {action.label}
            </Button>
          </div>
        );
      },
    },
  ];
}
