import type { Grn } from '@cold-storage/contracts';
import { requestWithAuth } from './api-client';
import { formatApiErrorMessage, parseApiResponse, type ParsedApiError } from './api-response';

const DEFAULT_PAGE_LIMIT = 500;
const DEFAULT_MAX_PAGES = 20;
const COMPATIBLE_FALLBACK_PAGE_LIMIT = 100;
const MAX_COMPATIBLE_RECORDS = DEFAULT_PAGE_LIMIT * DEFAULT_MAX_PAGES;

/**
 * Confirms an HTTP 400 validation rejection specifically caused by requesting
 * a page limit above a server's accepted upper bound (e.g. legacy max 100).
 */
function isPaginationLimitExceededError(parsed: ParsedApiError, attemptedLimit: number): boolean {
  if (parsed.status !== 400 || attemptedLimit <= COMPATIBLE_FALLBACK_PAGE_LIMIT) {
    return false;
  }
  const limitErrors = parsed.fieldErrors?.limit;
  if (!Array.isArray(limitErrors) || limitErrors.length === 0) {
    return false;
  }
  return limitErrors.some((msg) => /\b100\b|less than or equal|at most|exceed|maximum/i.test(msg));
}

function appendUniqueItems<T>(collected: T[], seenIds: Set<string>, pageItems: T[]): void {
  for (const item of pageItems) {
    const id =
      item && typeof item === 'object' && 'id' in item && typeof (item as { id?: unknown }).id === 'string'
        ? (item as { id: string }).id
        : null;
    if (id !== null) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    collected.push(item);
  }
}

/**
 * Fetches all pages from a paginated `{ items, total }` API endpoint cleanly
 * without silently truncating large datasets on page 1.
 */
export async function fetchAllPaginatedItems<T>(
  buildUrl: (page: number, limit: number) => string,
  options?: { pageLimit?: number; maxPages?: number; fallbackError?: string },
): Promise<{ ok: true; items: T[] } | { ok: false; error: string }> {
  let pageLimit = options?.pageLimit ?? DEFAULT_PAGE_LIMIT;
  let maxPages = options?.maxPages ?? DEFAULT_MAX_PAGES;
  let usedLimitFallback = false;

  const collected: T[] = [];
  const seenIds = new Set<string>();
  let rawCount = 0;
  let incomplete = false;

  for (let page = 1; page <= maxPages; page += 1) {
    const res = await requestWithAuth(buildUrl(page, pageLimit));
    const parsed = await parseApiResponse<{ items?: T[]; grns?: T[]; total?: number }>(res);
    if (!parsed.ok) {
      if (!usedLimitFallback && page === 1 && isPaginationLimitExceededError(parsed, pageLimit)) {
        usedLimitFallback = true;
        pageLimit = COMPATIBLE_FALLBACK_PAGE_LIMIT;
        maxPages = Math.max(maxPages, Math.ceil(MAX_COMPATIBLE_RECORDS / COMPATIBLE_FALLBACK_PAGE_LIMIT));
        page = 0; // next iteration restarts cleanly at page 1 with the compatible limit
        continue;
      }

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
    appendUniqueItems(collected, seenIds, pageItems);
    rawCount += pageItems.length;

    const total = data.total ?? rawCount;
    if (pageItems.length === 0 || pageItems.length < pageLimit || rawCount >= total) {
      incomplete = false;
      break;
    }
    incomplete = page === maxPages;
  }
  if (incomplete) {
    return {
      ok: false,
      error: options?.fallbackError ?? 'Pagination limit reached before all records could be loaded',
    };
  }
  return { ok: true, items: collected };
}

/**
 * Loads all facility GRNs matching the optional status filter across server pages
 * so stock/bond/outward/merge selectors are not silently capped at 100 rows.
 */
export async function fetchAllFacilityGrns(
  facilityId: string,
  options?: { status?: 'OPEN' | 'CLOSED'; includeCounts?: boolean },
): Promise<{ ok: true; items: Grn[] } | { ok: false; error: string }> {
  return fetchAllPaginatedItems<Grn>(
    (page, limit) => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (options?.status) params.set('status', options.status);
      if (options?.includeCounts === false) params.set('includeCounts', 'false');
      return `/api/facilities/${encodeURIComponent(facilityId)}/grns?${params.toString()}`;
    },
    { fallbackError: 'Failed to load facility GRNs' },
  );
}
