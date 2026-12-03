import type React from 'react';

/**
 * Shared DataTable interaction, sorting and accessibility helpers.
 */

export type SortDirection = 'asc' | 'desc';

export type SortType = 'text' | 'number' | 'date';

export interface SortableColumn<T> {
  key: string;
  sortable?: boolean;
  sortAccessor?: (row: T) => string | number | Date | null | undefined;
  sortType?: SortType;
}

export interface DataTableColumnGroup {
  key: string;
  header: React.ReactNode;
  align?: 'left' | 'right' | 'center';
  borderLeft?: boolean;
}

export interface DataTableColumn<T> extends SortableColumn<T> {
  key: string;
  header: React.ReactNode;
  /** Renders the cell content. Return value must be renderable (string, number, ReactNode). */
  render: (row: T, index: number) => React.ReactNode;
  /** Optional alignment override. Defaults to 'left'. */
  align?: 'left' | 'right' | 'center';
  /** Optional group key linking this column to a DataTableColumnGroup */
  group?: string;
  /** Optional left border to visually partition column groups */
  borderLeft?: boolean;
}

export interface DataTablePagination {
  page: number;
  /** Rows per page; drives the "Showing X-Y of Z" range. */
  pageSize: number;
  totalPages: number;
  totalRecords: number;
  onPageChange: (newPage: number) => void;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  groups?: DataTableColumnGroup[];
  rows: T[];
  /** Unique key extractor for each row */
  rowKey: (row: T, index: number) => string;
  caption?: string;
  loading?: boolean;
  loadingLabel?: string;
  error?: string | null;
  onRetry?: () => void;
  emptyMessage?: string;
  emptyAction?: {
    label: string;
    onClick: () => void;
    id?: string;
  };
  pagination?: DataTablePagination;
  onRowClick?: (row: T, index: number) => void;
  footer?: React.ReactNode;
  /** Active sort column key (controlled sorting) */
  sortBy?: string;
  /** Active sort direction (controlled sorting) */
  sortDirection?: SortDirection;
  /** Callback fired when a sortable column header is clicked */
  onSortChange?: (sortKey: string, direction: SortDirection) => void;
  /** Default sort column key (uncontrolled sorting) */
  defaultSortBy?: string;
  /** Default sort direction (uncontrolled sorting) */
  defaultSortDirection?: SortDirection;
}

/**
 * Determines whether an event target is an interactive child control inside a table cell.
 * When true, clicking or triggering keyboard events on this element must NOT activate
 * the containing table row's onRowClick handler.
 */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).closest !== 'function') {
    return false;
  }
  return Boolean(
    (target as HTMLElement).closest(
      'button, a, input, select, textarea, [role="button"], [role="menuitem"], [data-prevent-row-click]',
    ),
  );
}

/**
 * Determines whether a keyboard event on a clickable row should trigger the row click action.
 */
export function shouldTriggerRowClickOnKey(key: string): boolean {
  return key === 'Enter' || key === ' ';
}

/**
 * Calculates the next sort direction when toggling a column.
 * Switching to a new column resets direction to 'asc'.
 * Clicking the currently sorted column toggles between 'asc' and 'desc'.
 */
export function getNextSortDirection(
  currentKey: string | null,
  newKey: string,
  currentDirection?: SortDirection,
): SortDirection {
  if (currentKey !== newKey) {
    return 'asc';
  }
  return currentDirection === 'asc' ? 'desc' : 'asc';
}

/**
 * Compares two scalar or date values with type awareness and null-safety.
 * Missing / null / undefined values are placed at the end regardless of collation.
 */
export function compareValues(a: unknown, b: unknown, explicitType?: SortType): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;

  if (explicitType === 'number') {
    const numA = typeof a === 'number' ? a : Number(a);
    const numB = typeof b === 'number' ? b : Number(b);
    const validA = !isNaN(numA);
    const validB = !isNaN(numB);
    if (!validA && !validB) return 0;
    if (!validA) return 1;
    if (!validB) return -1;
    return numA - numB;
  }

  if (explicitType === 'date') {
    const timeA = a instanceof Date ? a.getTime() : new Date(String(a)).getTime();
    const timeB = b instanceof Date ? b.getTime() : new Date(String(b)).getTime();
    const validA = !isNaN(timeA);
    const validB = !isNaN(timeB);
    if (!validA && !validB) return 0;
    if (!validA) return 1;
    if (!validB) return -1;
    return timeA - timeB;
  }

  if (explicitType === 'text') {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  }

  // Automatic type inference
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() - b.getTime();
  }

  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Returns a new sorted array of rows based on the target column's accessor/key and direction.
 */
export function sortRows<T>(
  rows: readonly T[],
  column: SortableColumn<T>,
  direction: SortDirection,
): T[] {
  if (!rows || rows.length <= 1) return [...rows];

  return [...rows].sort((rowA, rowB) => {
    let valA: unknown;
    let valB: unknown;

    if (column.sortAccessor) {
      valA = column.sortAccessor(rowA);
      valB = column.sortAccessor(rowB);
    } else if (typeof rowA === 'object' && rowA !== null && column.key in rowA) {
      valA = (rowA as Record<string, unknown>)[column.key];
      valB = (rowB as Record<string, unknown>)[column.key];
    } else {
      valA = null;
      valB = null;
    }

    if (valA == null && valB == null) return 0;
    if (valA == null) return 1;
    if (valB == null) return -1;

    const cmp = compareValues(valA, valB, column.sortType);
    if (cmp === 0) return 0;
    return direction === 'asc' ? cmp : -cmp;
  });
}

/**
 * Resolves rows to render for uncontrolled sorting while keeping controlled sorting untouched.
 */
export function resolveDisplayRows<T>(params: {
  rows: T[];
  columns: SortableColumn<T>[];
  controlledSortBy?: string;
  activeSortKey?: string;
  activeSortDir?: SortDirection;
}): T[] {
  const { rows, columns, controlledSortBy, activeSortKey, activeSortDir } = params;
  if (controlledSortBy !== undefined || !activeSortKey || !activeSortDir) {
    return rows;
  }
  const targetCol = columns.find((c) => c.key === activeSortKey);
  if (!targetCol || !targetCol.sortable) {
    return rows;
  }
  return sortRows(rows, targetCol, activeSortDir);
}
