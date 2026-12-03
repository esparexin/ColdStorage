'use client';

import React from 'react';
import {
  isInteractiveTarget,
  shouldTriggerRowClickOnKey,
  type DataTableColumn,
} from './dataTable.helper';
import styles from './DataTable.module.css';

interface DataTableBodyProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  emptyMessage?: string;
  onRowClick?: (row: T, index: number) => void;
}

export function DataTableBody<T>({
  columns,
  rows,
  rowKey,
  emptyMessage,
  onRowClick,
}: DataTableBodyProps<T>) {
  const isClickable = Boolean(onRowClick);

  return (
    <tbody>
      {rows.length === 0 ? (
        <tr>
          <td colSpan={columns.length} className={styles.emptyCell}>
            {emptyMessage ?? 'No records found.'}
          </td>
        </tr>
      ) : (
        rows.map((row, index) => (
          <tr
            key={rowKey(row, index)}
            className={`${styles.tr} ${isClickable ? styles.clickableRow : ''}`.trim()}
            onClick={
              isClickable
                ? (e) => {
                    if (!isInteractiveTarget(e.target)) onRowClick?.(row, index);
                  }
                : undefined
            }
            onKeyDown={
              isClickable
                ? (e) => {
                    if (!isInteractiveTarget(e.target) && shouldTriggerRowClickOnKey(e.key)) {
                      e.preventDefault();
                      onRowClick?.(row, index);
                    }
                  }
                : undefined
            }
            tabIndex={isClickable ? 0 : undefined}
          >
            {columns.map((col) => (
              <td
                key={col.key}
                className={styles.td}
                style={{
                  textAlign: col.align ?? 'left',
                  borderLeft: col.borderLeft ? '1px solid var(--color-border)' : undefined,
                }}
              >
                {col.render(row, index)}
              </td>
            ))}
          </tr>
        ))
      )}
    </tbody>
  );
}
