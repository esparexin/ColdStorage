import type { ErrorCode, ValidationDetails } from '@cold-storage/contracts';
import { invalidateCache, invalidateFacilityReadCaches } from './api-cache';
import { requestWithAuth } from './api-client';

export interface ParsedApiSuccess<T> {
  ok: true;
  status: number;
  data: T;
}

export interface ParsedApiError {
  ok: false;
  status: number;
  error: string;
  code?: ErrorCode;
  details?: ValidationDetails;
  fieldErrors?: Record<string, string[]>;
  formErrors?: string[];
}

export type ParsedApiResponse<T> = ParsedApiSuccess<T> | ParsedApiError;

/**
 * Safely parses any fetch Response (from requestWithAuth or direct fetch),
 * handling JSON syntax errors, proxy HTML responses, and unpacking
 * structured validation fieldErrors and error codes.
 */
export async function parseApiResponse<T = unknown>(res: Response): Promise<ParsedApiResponse<T>> {
  let body: unknown = null;
  const contentType = res.headers.get('content-type') ?? '';

  if (contentType.includes('application/json')) {
    try {
      body = await res.json();
    } catch {
      body = null;
    }
  } else {
    try {
      body = await res.json();
    } catch {
      body = null;
    }
  }

  if (res.ok) {
    return {
      ok: true,
      status: res.status,
      data: (body ?? {}) as T,
    };
  }

  const errObj = (typeof body === 'object' && body !== null ? body : {}) as {
    error?: string;
    code?: ErrorCode;
    details?: {
      fieldErrors?: Record<string, string[]>;
      formErrors?: string[];
    };
  };

  const status = res.status;
  let fallbackMessage = `Request failed with HTTP ${status}`;
  if (status === 401) fallbackMessage = 'Session expired or unauthorized. Please log in again.';
  else if (status === 403) fallbackMessage = 'You do not have permission to perform this action.';
  else if (status === 404) fallbackMessage = 'The requested resource was not found.';
  else if (status === 409) fallbackMessage = 'A conflicting record already exists.';
  else if (status >= 500) fallbackMessage = 'Server is temporarily unavailable. Please try again later.';

  const error =
    typeof errObj.error === 'string' && errObj.error.trim().length > 0
      ? errObj.error
      : fallbackMessage;

  const fieldErrors = errObj.details?.fieldErrors;
  const formErrors = errObj.details?.formErrors;

  return {
    ok: false,
    status,
    error,
    code: errObj.code,
    details: errObj.details
      ? { fieldErrors: fieldErrors ?? {}, formErrors: formErrors ?? [] }
      : undefined,
    fieldErrors,
    formErrors,
  };
}

/**
 * Extracts a user-facing formatted message from an API error response.
 * If validation field errors exist, formats them legibly: "Error: field: msg1 | field2: msg2".
 */
export function formatApiErrorMessage(err: ParsedApiError): string {
  if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) {
    const lines = Object.entries(err.fieldErrors).map(
      ([field, msgs]) => `${field}: ${msgs.join(', ')}`,
    );
    return `${err.error}: ${lines.join(' | ')}`;
  }
  if (err.formErrors && err.formErrors.length > 0) {
    return `${err.error}: ${err.formErrors.join(' | ')}`;
  }
  return err.error;
}

export interface ApiJsonRequestOptions extends RequestInit {
  jsonBody?: unknown;
}

const inFlightJsonGets = new Map<string, Promise<unknown>>();
let jsonRequestEpoch = 0;

function buildGetCoalesceKey(url: string, headers: Headers, init: RequestInit): string | null {
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET') return null;
  if (init.signal || init.body !== undefined) return null;
  if (init.cache === 'no-store' || init.cache === 'reload') return null;
  if (url.includes('/api/auth/')) return null;

  const headerPairs: string[] = [];
  headers.forEach((value, key) => {
    headerPairs.push(`${key.toLowerCase()}=${value}`);
  });
  headerPairs.sort();

  return [url, headerPairs.join('&'), init.credentials ?? '', init.mode ?? '', String(jsonRequestEpoch)].join('|');
}

async function executeJsonRequest<T>(url: string, requestInit: RequestInit): Promise<T> {
  const res = await requestWithAuth(url, requestInit);
  const parsed = await parseApiResponse<T>(res);
  if (!parsed.ok) {
    throw new Error(formatApiErrorMessage(parsed));
  }
  return parsed.data;
}

/**
 * Issues an authenticated request via requestWithAuth, parses the JSON response
 * with parseApiResponse, and throws a formatted Error on non-OK responses.
 */
function invalidateCachesAfterMutation(url: string): void {
  if (url.startsWith('/api/auth/')) return;
  const facMatch = /\/api\/facilities\/([^/?]+)/.exec(url);
  if (facMatch?.[1]) {
    invalidateFacilityReadCaches(decodeURIComponent(facMatch[1]));
  }
  if (url.includes('/import/customers') || url.startsWith('/api/customers')) invalidateCache('/api/customers');
  if (url.startsWith('/api/commodities')) invalidateCache('/api/commodities');
  if (/^\/api\/facilities(?:\/[^/?]+)?(?:$|\?)/.test(url)) invalidateCache('/api/facilities');
  if (url.startsWith('/api/settings')) invalidateCache('/api/settings');
  if (url.startsWith('/api/roles')) invalidateCache('/api/roles');
}

export async function requestApiJson<T = unknown>(
  url: string,
  options: ApiJsonRequestOptions = {},
): Promise<T> {
  const { jsonBody, headers: rawHeaders, body, ...rest } = options;
  const headers = new Headers(rawHeaders);
  let resolvedBody = body;

  if (jsonBody !== undefined) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    resolvedBody = JSON.stringify(jsonBody);
  }

  const requestInit: RequestInit = { ...rest, headers, body: resolvedBody };
  const coalesceKey = buildGetCoalesceKey(url, headers, requestInit);

  if (!coalesceKey) {
    // Non-GET mutations or auth calls advance the epoch so subsequent GETs never join older flights.
    jsonRequestEpoch += 1;
    inFlightJsonGets.clear();
    const result = await executeJsonRequest<T>(url, requestInit);
    invalidateCachesAfterMutation(url);
    return result;
  }

  const existingFlight = inFlightJsonGets.get(coalesceKey);
  if (existingFlight) {
    return (await existingFlight) as T;
  }

  const flightPromise = executeJsonRequest<T>(url, requestInit);
  inFlightJsonGets.set(coalesceKey, flightPromise);
  try {
    return await flightPromise;
  } finally {
    // Coalesce keys include jsonRequestEpoch, so deleting coalesceKey cannot remove a post-mutation flight.
    inFlightJsonGets.delete(coalesceKey);
  }
}
