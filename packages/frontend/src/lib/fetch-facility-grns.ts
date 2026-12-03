import type { Grn } from '@cold-storage/contracts';
import { requestWithAuth } from './api-client';
import { formatApiErrorMessage, parseApiResponse } from './api-response';

const DEFAULT_PAGE_LIMIT = 500;
const DEFAULT_MAX_PAGES = 20;

/**
 * Fetches all pages from a paginated `{ items, total }` API endpoint cleanly
 * without silently truncating large datasets on page 1.
 */
export async function fetchAllPaginatedItems<T>(
  buildUrl: (page: number, limit: number) => string,
  options?: { pageLimit?: number; maxPages?: number; fallbackError?: string },
): Promise<{ ok: true; items: T[] } | { ok: false; error: string }> {
  const pageLimit = options?.pageLimit ?? DEFAULT_PAGE_LIMIT;
  const maxPages = options?.maxPages ?? DEFAULT_MAX_PAGES;
  const collected: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const res = await requestWithAuth(buildUrl(page, pageLimit));
    const parsed = await parseApiResponse<{ items?: T[]; grns?: T[]; total?: number }>(res);
    if (!parsed.ok) {
      const message = formatApiErrorMessage(parsed);
      return {
        ok: false,
        error:
          options?.fallbackError && message.startsWith('Request failed with HTTP')
            ? options.fallbackError
            : message || options?.fallbackError || `Error ${parsed.status}`,
      };
    }
    const data = parsed.data;
    const pageItems = data.items ?? data.grns ?? [];
    collected.push(...pageItems);

    const total = data.total ?? collected.length;
    if (pageItems.length < pageLimit || collected.length >= total) {
      break;
    }
  }
  return { ok: true, items: collected };
}

/**
 * Loads all facility GRNs matching the optional status filter across server pages
 * so stock/bond/outward/merge selectors are not silently capped at 100 rows.
 */
export async function fetchAllFacilityGrns(
  facilityId: string,
  options?: { status?: 'OPEN' | 'CLOSED' },
): Promise<{ ok: true; items: Grn[] } | { ok: false; error: string }> {
  return fetchAllPaginatedItems<Grn>(
    (page, limit) => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (options?.status) params.set('status', options.status);
      return `/api/facilities/${encodeURIComponent(facilityId)}/grns?${params.toString()}`;
    },
    { fallbackError: 'Failed to load facility GRNs' },
  );
}
