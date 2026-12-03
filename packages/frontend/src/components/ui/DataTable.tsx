'use client';

import React from 'react';
import { DataTableBody } from './DataTableBody';
import { DataTableHead } from './DataTableHead';
import { FeedbackStates } from './FeedbackStates';
import { Pagination } from './Pagination';
import {
  getNextSortDirection,
  resolveDisplayRows,
  type DataTableColumn,
  type DataTableColumnGroup,
  type DataTablePagination,
  type DataTableProps,
  type SortDirection,
  type SortType,
} from './dataTable.helper';
import styles from './DataTable.module.css';

export type {
  DataTableColumn,
  DataTableColumnGroup,
  DataTablePagination,
  DataTableProps,
  SortDirection,
  SortType,
};

export function DataTable<T>({
  columns,
  groups,
  rows,
  rowKey,
  caption,
  loading = false,
  loadingLabel,
  error,
  onRetry,
  emptyMessage,
  emptyAction,
  pagination,
  onRowClick,
  footer,
  sortBy,
  sortDirection,
  onSortChange,
  defaultSortBy,
  defaultSortDirection,
}: DataTableProps<T>) {
  const [internalSort, setInternalSort] = React.useState<{
    key: string;
    direction: SortDirection;
  } | null>(() =>
    defaultSortBy ? { key: defaultSortBy, direction: defaultSortDirection ?? 'asc' } : null,
  );

  const activeSortKey = sortBy !== undefined ? sortBy : internalSort?.key;
  const activeSortDir = sortDirection !== undefined ? sortDirection : internalSort?.direction;

  const handleSortClick = (colKey: string) => {
    const nextDir = getNextSortDirection(activeSortKey ?? null, colKey, activeSortDir);
    if (onSortChange) onSortChange(colKey, nextDir);
    if (sortBy === undefined) setInternalSort({ key: colKey, direction: nextDir });
  };

  const displayRows = React.useMemo(
    () =>
      resolveDisplayRows({
        rows,
        columns,
        controlledSortBy: sortBy,
        activeSortKey,
        activeSortDir,
      }),
    [rows, columns, sortBy, activeSortKey, activeSortDir],
  );

  if (loading) return <FeedbackStates.Loading label={loadingLabel ?? 'Loading data…'} />;
  if (error) return <FeedbackStates.Error message={error} onRetry={onRetry} />;
  if (displayRows.length === 0 && (emptyMessage || emptyAction)) {
    return (
      <FeedbackStates.Empty message={emptyMessage ?? 'No records found.'} action={emptyAction} />
    );
  }

  return (
    <div className={styles.container}>
      <div
        className={styles.tableWrapper}
        role={caption ? 'region' : undefined}
        aria-label={caption}
      >
        <table className={styles.table}>
          {caption && <caption className={styles.caption}>{caption}</caption>}
          <DataTableHead
            columns={columns}
            groups={groups}
            activeSortKey={activeSortKey}
            activeSortDir={activeSortDir}
            onSortClick={handleSortClick}
          />
          <DataTableBody
            columns={columns}
            rows={displayRows}
            rowKey={rowKey}
            emptyMessage={emptyMessage}
            onRowClick={onRowClick}
          />
          {footer && <tfoot>{footer}</tfoot>}
        </table>
      </div>

      {pagination && (
        <Pagination
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalPages={pagination.totalPages}
          totalRecords={pagination.totalRecords}
          onPageChange={pagination.onPageChange}
        />
      )}
    </div>
  );
}
