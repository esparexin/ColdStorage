/**
 * api-cache.ts — In-memory client cache for static and reference data.
 *
 * Guarantees:
 * - Module-scoped memory cache (browser heap only; never written to localStorage/sessionStorage).
 * - Single-flight deduplication: concurrent reads for the same URL share one in-flight Promise.
 * - TTL-bounded: fresh entries return instantly without network round-trips.
 * - Standard Response compatibility: returns a new Fetch Response, drop-in replacement for requestWithAuth.
 * - Targeted invalidation: enables clearing by URL prefix when mutations occur.
 */

import * as apiClient from './api-client';

export const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DETAIL_CACHE_TTL_MS = 30 * 1000; // 30 seconds for modal/dashboard read caches

interface CacheEntry {
  data: unknown;
  status: number;
  headers: Record<string, string>;
  expiresAt: number;
}

interface InFlightResult {
  entry?: CacheEntry;
  errorResponse?: Response;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<InFlightResult>>();
const staleFlights = new WeakSet<Promise<InFlightResult>>();

function isMatchingUrl(key: string, pattern: string | RegExp): boolean {
  return typeof pattern === 'string' ? key.startsWith(pattern) : pattern.test(key);
}

function createCachedResponse(entry: CacheEntry): Response {
  return new Response(JSON.stringify(entry.data), {
    status: entry.status,
    headers: {
      ...entry.headers,
      'Content-Type': 'application/json',
      'X-Client-Cache': 'HIT',
    },
  });
}

export interface CachedRequestOptions extends RequestInit {
  ttlMs?: number;
  force?: boolean;
}

/**
 * Fetches via requestWithAuth with module-level in-memory caching and request coalescing.
 * Only GET requests are cached. Non-GET methods bypass the cache and pass through directly.
 */
export async function cachedRequestWithAuth(
  url: string,
  options: CachedRequestOptions = {},
): Promise<Response> {
  const method = (options.method ?? 'GET').toUpperCase();
  if (method !== 'GET') {
    return apiClient.requestWithAuth(url, options);
  }

  const { ttlMs = DEFAULT_CACHE_TTL_MS, force = false, ...fetchOptions } = options;

  // 1. Cache HIT
  if (!force) {
    const existing = cache.get(url);
    if (existing && Date.now() < existing.expiresAt) {
      return createCachedResponse(existing);
    }
  }

  // 2. Coalesce in-flight requests or start a new flight
  let flightPromise = inFlight.get(url);
  if (!flightPromise) {
    flightPromise = (async (): Promise<InFlightResult> => {
      try {
        const res = await apiClient.requestWithAuth(url, fetchOptions);
        if (!res.ok) {
          return { errorResponse: res };
        }

        const text = await res.text();
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          // Non-JSON response, do not cache
          return {
            errorResponse: new Response(text, {
              status: res.status,
              statusText: res.statusText,
              headers: res.headers,
            }),
          };
        }

        const headers: Record<string, string> = {};
        res.headers.forEach((val, key) => {
          headers[key] = val;
        });

        const entry: CacheEntry = {
          data: parsed,
          status: res.status,
          headers,
          expiresAt: Date.now() + ttlMs,
        };

        if (!staleFlights.has(flightPromise!)) {
          cache.set(url, entry);
        }
        return { entry };
      } finally {
        if (inFlight.get(url) === flightPromise) {
          inFlight.delete(url);
        }
      }
    })();

    inFlight.set(url, flightPromise);
  }

  const result = await flightPromise;
  if (result.entry) {
    return createCachedResponse(result.entry);
  }

  return (
    result.errorResponse?.clone() ?? new Response(null, { status: 500, statusText: 'Fetch failed' })
  );
}

/**
 * Direct typed JSON fetcher from cache.
 */
export async function fetchCachedJson<T>(url: string, options?: CachedRequestOptions): Promise<T> {
  const res = await cachedRequestWithAuth(url, options);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

/**
 * Invalidates cache entries matching a prefix or RegExp pattern.
 */
export function invalidateCache(pattern?: string | RegExp): void {
  if (!pattern) {
    for (const flight of inFlight.values()) staleFlights.add(flight);
    inFlight.clear();
    cache.clear();
    return;
  }
  for (const key of Array.from(cache.keys())) {
    if (isMatchingUrl(key, pattern)) {
      cache.delete(key);
    }
  }
  for (const [key, flight] of Array.from(inFlight.entries())) {
    if (isMatchingUrl(key, pattern)) {
      staleFlights.add(flight);
      inFlight.delete(key);
    }
  }
}

/**
 * Invalidates volatile dashboard and GRN detail read caches after facility mutations.
 */
export function invalidateFacilityReadCaches(facilityId: string): void {
  const prefixes = new Set([facilityId, encodeURIComponent(facilityId)]);
  for (const id of prefixes) {
    invalidateCache(`/api/facilities/${id}/dashboard/summary`);
    invalidateCache(`/api/facilities/${id}/internal-movements/grn/`);
    invalidateCache(`/api/facilities/${id}/grns/`);
  }
}

/** Centralized post-mutation cache invalidation covering all non-auth writes & auth session boundaries. */
export function invalidateCachesAfterMutation(url: string): void {
  if (url.startsWith('/api/auth/')) {
    if (url.includes('/logout') || url.includes('/login')) clearCache();
    return;
  }
  const facMatch = /\/api\/facilities\/([^/?]+)/.exec(url);
  if (facMatch?.[1]) invalidateFacilityReadCaches(decodeURIComponent(facMatch[1]));
  if (url.includes('/import/customers') || url.startsWith('/api/customers'))
    invalidateCache('/api/customers');
  if (url.startsWith('/api/commodities')) invalidateCache('/api/commodities');
  if (/^\/api\/facilities(?:\/[^/?]+)?(?:$|\?)/.test(url)) invalidateCache('/api/facilities');
  if (url.startsWith('/api/settings')) invalidateCache('/api/settings');
  if (url.startsWith('/api/roles')) invalidateCache('/api/roles');
}

/** Registers a post-mutation callback on apiClient when exported (skipped safely under partial test mocks). */
export function registerClientMutationHook(hook: (url: string) => void): void {
  if (
    Object.keys(apiClient).includes('registerMutationHook') &&
    typeof apiClient.registerMutationHook === 'function'
  ) {
    apiClient.registerMutationHook(hook);
  }
}

registerClientMutationHook(invalidateCachesAfterMutation);

/**
 * Clears all cached entries and aborts in-flight references.
 */
export function clearCache(): void {
  for (const flight of inFlight.values()) staleFlights.add(flight);
  cache.clear();
  inFlight.clear();
}

/**
 * Returns the current number of cached entries (for diagnostics and testing).
 */
export function getCachedEntryCount(): number {
  return cache.size;
}
