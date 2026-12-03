import { healthResponseSchema } from '@cold-storage/contracts';

export interface ConnectivityRow {
  label: string;
  value: string;
  state: 'ok' | 'fail';
}

export interface ConnectivityState {
  rows: ConnectivityRow[];
  checkedAt: string | null;
  error: string | null;
  checking: boolean;
}

interface HealthFallbackBody {
  status?: string;
  service?: string;
  database?: { state?: string; configured?: boolean };
  checkedAt?: string;
}

/** Same-origin relative paths: the browser talks to the Next.js rewrite, which proxies to the API. */
export function resolveApiBaseUrl(): string {
  if (typeof window === 'undefined') return 'same-origin (/api)';
  return `${window.location.origin}/api`;
}

export function buildConnectivityResult(
  raw: unknown,
  responseOk: boolean,
  status: number,
  apiBaseUrl: string,
): { rows: ConnectivityRow[]; checkedAt: string } {
  const parsed = healthResponseSchema.safeParse(raw);
  const body: HealthFallbackBody = parsed.success ? parsed.data : (raw as HealthFallbackBody);

  return {
    rows: [
      { label: 'API base URL', value: apiBaseUrl, state: 'ok' },
      { label: 'API reachable', value: `HTTP ${status}`, state: responseOk ? 'ok' : 'fail' },
      {
        label: 'Service',
        value: body.service ?? 'unreported',
        state: body.service ? 'ok' : 'fail',
      },
      {
        label: 'Database',
        value: body.database?.configured ? (body.database.state ?? 'unknown') : 'not configured',
        state: body.database?.state === 'connected' ? 'ok' : 'fail',
      },
    ],
    checkedAt: body.checkedAt ?? new Date().toISOString(),
  };
}

export function formatConnectivityError(err: unknown): string {
  if (err instanceof Error && err.name === 'AbortError') {
    return 'Request timed out after 8s';
  }
  return err instanceof Error ? err.message : 'Network request failed';
}
