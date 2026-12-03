'use client';

import { seasonYearForInwardDate, type Grn } from '@cold-storage/contracts';
import { Badge, DataTable } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import { formatAvailableBagsSplit, resolveSourceSeasonBadge } from './mergeSeasonDisplay.helper';
import lotStyles from './MergeLotCard.module.css';

interface MergeSourceTableProps {
  eligibleSources: Grn[];
  selectedSourceIds: string[];
  targetGrnDate: Date | string;
  submitting: boolean;
  onToggleSource: (id: string) => void;
  initiatingGrnId?: string;
  targetGrnId?: string;
}

export function MergeSourceTable({
  eligibleSources,
  selectedSourceIds,
  targetGrnDate,
  submitting,
  onToggleSource,
  initiatingGrnId,
  targetGrnId,
}: MergeSourceTableProps) {
  const targetSeason = seasonYearForInwardDate(targetGrnDate);

  return (
    <DataTable
      columns={[
        {
          key: 'select',
          header: 'Sel',
          render: (sg) => {
            const isInitiatingSource = sg.id === initiatingGrnId && targetGrnId !== initiatingGrnId;
            return (
              <input
                id={`select-source-${sg.id}`}
                aria-label={`Select GRN ${sg.grnNumber}`}
                type="checkbox"
                checked={selectedSourceIds.includes(sg.id)}
                onChange={() => !isInitiatingSource && onToggleSource(sg.id)}
                onClick={(e) => e.stopPropagation()}
                disabled={submitting || isInitiatingSource}
              />
            );
          },
        },
        {
          key: 'grnNumber',
          header: 'GRN & Season',
          sortable: true,
          sortType: 'text',
          sortAccessor: (sg) => sg.grnNumber,
          render: (sg) => {
            const seasonBadge = resolveSourceSeasonBadge(sg.date, targetSeason);
            return (
              <div>
                <span className={lotStyles.tableCellPrimary}>{sg.grnNumber}</span>
                <div className={lotStyles.tableCellSubRow}>
                  <span className={lotStyles.tableCellMuted}>{formatDisplayDate(sg.date)}</span>
                  {seasonBadge && <Badge variant={seasonBadge.variant}>{seasonBadge.label}</Badge>}
                </div>
              </div>
            );
          },
        },
        {
          key: 'customerName',
          header: 'Customer',
          sortable: true,
          sortType: 'text',
          sortAccessor: (sg) => sg.customerName,
          render: (sg) => sg.customerName,
        },
        {
          key: 'commodity',
          header: 'Commodity',
          sortable: true,
          sortType: 'text',
          sortAccessor: (sg) => sg.commodityName,
          render: (sg) => sg.commodityName,
        },
        {
          key: 'availableBags',
          header: 'Available Bags',
          align: 'right',
          sortable: true,
          sortType: 'number',
          sortAccessor: (sg) => sg.closingBags ?? sg.bags,
          render: (sg) => {
            const { total, splitText } = formatAvailableBagsSplit(sg);
            return (
              <div>
                <span className={lotStyles.tableCellPrimary}>{total}</span>
                {splitText && <div className={lotStyles.tableCellMuted}>{splitText}</div>}
              </div>
            );
          },
        },
        {
          key: 'rent',
          header: 'Rent',
          align: 'right',
          render: (sg) => (sg.rentAmount != null ? `₹${sg.rentAmount.toLocaleString('en-IN')}` : '—'),
        },
        {
          key: 'loan',
          header: 'Loan',
          align: 'center',
          render: (sg) => (
            <Badge variant={sg.loanStatus === 'CLEARED' ? 'success' : 'neutral'}>
              {sg.loanStatus === 'CLEARED' ? 'Cleared' : 'None'}
            </Badge>
          ),
        },
      ]}
      rows={eligibleSources}
      rowKey={(sg) => sg.id}
      caption="Source GRNs to Merge"
      onRowClick={!submitting ? (sg) => {
        if (sg.id === initiatingGrnId && targetGrnId !== initiatingGrnId) return;
        onToggleSource(sg.id);
      } : undefined}
    />
  );
}
