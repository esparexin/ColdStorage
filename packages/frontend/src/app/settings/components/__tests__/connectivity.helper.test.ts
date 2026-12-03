import { describe, expect, it } from 'vitest';
import {
  buildConnectivityResult,
  formatConnectivityError,
  resolveApiBaseUrl,
} from '../connectivity.helper';

describe('connectivity.helper', () => {
  it('resolves same-origin fallback when window is undefined', () => {
    expect(resolveApiBaseUrl()).toBe('same-origin (/api)');
  });

  it('builds healthy rows when health schema validates', () => {
    const result = buildConnectivityResult(
      {
        status: 'ok',
        service: 'cold-storage-api',
        database: { state: 'connected', configured: true },
        checkedAt: '2026-12-03T04:00:00.000Z',
      },
      true,
      200,
      'http://localhost:3000/api',
    );

    expect(result.checkedAt).toBe('2026-12-03T04:00:00.000Z');
    expect(result.rows).toEqual([
      { label: 'API base URL', value: 'http://localhost:3000/api', state: 'ok' },
      { label: 'API reachable', value: 'HTTP 200', state: 'ok' },
      { label: 'Service', value: 'cold-storage-api', state: 'ok' },
      { label: 'Database', value: 'connected', state: 'ok' },
    ]);
  });

  it('marks reachable and database as fail when degraded', () => {
    const result = buildConnectivityResult(
      {
        status: 'error',
        database: { configured: false },
      },
      false,
      503,
      'http://localhost:3000/api',
    );

    expect(result.rows[1]).toEqual({ label: 'API reachable', value: 'HTTP 503', state: 'fail' });
    expect(result.rows[2]).toEqual({ label: 'Service', value: 'unreported', state: 'fail' });
    expect(result.rows[3]).toEqual({ label: 'Database', value: 'not configured', state: 'fail' });
  });

  it('formats abort timeout and generic errors cleanly', () => {
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    expect(formatConnectivityError(abortErr)).toBe('Request timed out after 8s');
    expect(formatConnectivityError(new Error('ECONNREFUSED'))).toBe('ECONNREFUSED');
    expect(formatConnectivityError('unknown')).toBe('Network request failed');
  });
});
