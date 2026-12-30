import type { GrnSortDirection, GrnSortField, GrnStatus, LoanStatus } from '@cold-storage/contracts';

export type GrnProfileTab = '' | 'ACTIVE' | 'PARTIAL' | 'PENDING_PAYMENT' | 'CLOSED' | 'MERGED';
export type GrnStatusTab = GrnProfileTab;

export interface GrnTabCounts {
  all: number;
  active: number;
  partial: number;
  pendingPayment: number;
  closed: number;
  merged: number;
}

export const DEFAULT_GRN_TAB_COUNTS: GrnTabCounts = {
  all: 0,
  active: 0,
  partial: 0,
  pendingPayment: 0,
  closed: 0,
  merged: 0,
};

export const VALID_GRN_TABS: Record<string, GrnProfileTab> = {
  '': '',
  'ALL': '',
  'ACTIVE': 'ACTIVE',
  'PARTIAL': 'PARTIAL',
  'PENDING_PAYMENT': 'PENDING_PAYMENT',
  'PENDING': 'PENDING_PAYMENT',
  'DUE': 'PENDING_PAYMENT',
  'CLOSED': 'CLOSED',
  'MERGED': 'MERGED',
  'OPEN': 'ACTIVE',
};

export function resolveInitialGrnTab(search?: string, storedTab?: string | null): GrnProfileTab {
  try {
    const params = new URLSearchParams(
      search ?? (typeof window !== 'undefined' ? window.location.search : ''),
    );
    const tabParam = (params.get('tab') || params.get('status'))?.trim().toUpperCase();
    if (tabParam && tabParam in VALID_GRN_TABS) {
      return VALID_GRN_TABS[tabParam];
    }
    const stored = (
      storedTab ?? (typeof window !== 'undefined' ? sessionStorage.getItem('grn_active_tab') : null)
    )?.trim().toUpperCase();
    if (stored && stored in VALID_GRN_TABS) {
      return VALID_GRN_TABS[stored];
    }
  } catch {
    // Graceful fallback
  }
  return '';
}

export function syncGrnTabToLocation(tab: GrnProfileTab): void {
  if (typeof window === 'undefined') return;
  try {
    if (tab) {
      sessionStorage.setItem('grn_active_tab', tab);
    } else {
      sessionStorage.removeItem('grn_active_tab');
    }
    const url = new URL(window.location.href);
    if (tab) {
      url.searchParams.set('tab', tab.toLowerCase());
    } else {
      url.searchParams.delete('tab');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Graceful fallback
  }
}

export function ensureGrnTabInUrl(statusFilter: GrnProfileTab): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const urlTab = url.searchParams.get('tab') || url.searchParams.get('status');
    if (statusFilter && !urlTab) {
      url.searchParams.set('tab', statusFilter.toLowerCase());
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // ignore
  }
}

export function parseGrnTabFromSearch(search: string): GrnProfileTab | null {
  const params = new URLSearchParams(search);
  const tabParam = (params.get('tab') || params.get('status'))?.trim().toUpperCase();
  if (!tabParam) return '';
  if (tabParam in VALID_GRN_TABS) return VALID_GRN_TABS[tabParam];
  return null;
}

export function resolveInitialGrnSearch(search?: string): string {
  try {
    const params = new URLSearchParams(
      search ?? (typeof window !== 'undefined' ? window.location.search : ''),
    );
    return params.get('search')?.trim() ?? '';
  } catch {
    return '';
  }
}

export function buildGrnListQueryParams(filters: {
  page: number;
  limit: number;
  statusFilter?: GrnProfileTab;
  status?: GrnStatus;
  customerFilter?: string;
  commodityFilter?: string;
  searchTerm?: string;
  isBondForLoan?: boolean;
  loanStatus?: LoanStatus;
  sortBy?: GrnSortField;
  sortDir?: GrnSortDirection;
  includeStockMeta?: boolean;
  includeCounts?: boolean;
}): URLSearchParams {
  const params = new URLSearchParams();
  params.set('page', String(filters.page));
  params.set('limit', String(filters.limit));
  if (filters.statusFilter) params.set('tab', filters.statusFilter);
  if (filters.status) params.set('status', filters.status);
  if (filters.customerFilter) params.set('customerId', filters.customerFilter);
  if (filters.commodityFilter) params.set('commodityId', filters.commodityFilter);
  if (filters.searchTerm?.trim()) params.set('search', filters.searchTerm.trim());
  if (filters.isBondForLoan !== undefined) params.set('isBondForLoan', String(filters.isBondForLoan));
  if (filters.loanStatus) params.set('loanStatus', filters.loanStatus);
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.sortDir) params.set('sortDir', filters.sortDir);
  if (filters.includeStockMeta) params.set('includeStockMeta', 'true');
  if (filters.includeCounts === false) params.set('includeCounts', 'false');
  return params;
}
