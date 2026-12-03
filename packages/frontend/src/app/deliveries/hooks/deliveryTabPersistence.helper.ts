export type DeliveryStatusTab = '' | 'ACTIVE' | 'CLOSED' | 'DUE';
export type DeliveryViewTab = 'listing' | 'issue';

export const VALID_DELIVERY_STATUS_TABS: Record<string, DeliveryStatusTab> = {
  '': '',
  'ALL': '',
  'ACTIVE': 'ACTIVE',
  'ISSUED': 'ACTIVE',
  'CLOSED': 'CLOSED',
  'DUE': 'DUE',
  'DUE_PAYMENT': 'DUE',
  'UNSETTLED': 'DUE',
  'PARTIAL': 'DUE',
  'PARTIALLY_PAID': 'DUE',
};

export function resolveInitialDeliveryStatusTab(
  search?: string,
  storedTab?: string | null,
): DeliveryStatusTab {
  try {
    const params = new URLSearchParams(
      search ?? (typeof window !== 'undefined' ? window.location.search : ''),
    );
    const tabParam = (params.get('tab') || params.get('status'))?.trim().toUpperCase();
    if (tabParam && tabParam in VALID_DELIVERY_STATUS_TABS) {
      return VALID_DELIVERY_STATUS_TABS[tabParam];
    }
    const stored = (
      storedTab !== undefined
        ? storedTab
        : typeof window !== 'undefined'
          ? sessionStorage.getItem('delivery_active_tab')
          : null
    )
      ?.trim()
      .toUpperCase();
    if (stored && stored in VALID_DELIVERY_STATUS_TABS) {
      return VALID_DELIVERY_STATUS_TABS[stored];
    }
  } catch {
    // Graceful fallback
  }
  return 'ACTIVE';
}

export function syncDeliveryStatusTabToLocation(tab: DeliveryStatusTab): void {
  if (typeof window === 'undefined') return;
  try {
    if (tab) {
      sessionStorage.setItem('delivery_active_tab', tab);
    } else {
      sessionStorage.removeItem('delivery_active_tab');
    }
  } catch {
    // Graceful fallback for storage
  }

  try {
    const url = new URL(window.location.href, 'http://localhost');
    if (tab === 'CLOSED') {
      url.searchParams.set('tab', 'closed');
    } else if (tab === 'DUE') {
      url.searchParams.set('tab', 'due');
    } else if (tab === '') {
      url.searchParams.set('tab', 'all');
    } else {
      url.searchParams.set('tab', 'active');
    }
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // Graceful fallback for history
  }
}

const TAB_SLUG_MAP: Record<string, string> = { CLOSED: 'closed', DUE: 'due', '': 'all' };

export function resolveDeliveryTabSlug(tab: DeliveryStatusTab | 'ACTIVE'): string {
  return TAB_SLUG_MAP[tab] ?? 'active';
}

export function getFilteredDeliveryEmptyMessage(searchTerm: string, statusTab: DeliveryStatusTab): string {
  if (searchTerm) return `No delivery challans matching "${searchTerm}".`;
  if (statusTab === 'CLOSED') return 'No closed delivery challans found for this facility.';
  if (statusTab === 'DUE') return 'No delivery challans with due payments found for this facility.';
  if (statusTab === 'ACTIVE') return 'No active delivery challans found for this facility.';
  return 'No delivery challans found.';
}
