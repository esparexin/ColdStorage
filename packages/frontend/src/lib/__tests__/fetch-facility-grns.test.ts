import { afterEach, describe, expect, it, vi } from 'vitest';
import * as apiClient from '../api-client';
import { fetchAllFacilityGrns, fetchAllPaginatedItems } from '../fetch-facility-grns';

describe('fetch-facility-grns pagination & api-response error parity', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('aggregates multiple pages from { items, total } and stops when total is reached', async () => {
    const spy = vi
      .spyOn(apiClient, 'requestWithAuth')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: '1' }, { id: '2' }], total: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: '3' }], total: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const result = await fetchAllPaginatedItems<{ id: string }>(
      (page, limit) => `/api/test?page=${page}&limit=${limit}`,
      { pageLimit: 2 },
    );

    expect(result).toEqual({
      ok: true,
      items: [{ id: '1' }, { id: '2' }, { id: '3' }],
    });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenNthCalledWith(1, '/api/test?page=1&limit=2');
    expect(spy).toHaveBeenNthCalledWith(2, '/api/test?page=2&limit=2');
  });

  it('builds encoded facility GRNs URL with optional status and supports { grns, total } payload', async () => {
    const spy = vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
      new Response(JSON.stringify({ grns: [{ id: 'grn-1' }], total: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await fetchAllFacilityGrns('fac/1', { status: 'OPEN' });

    expect(result).toEqual({ ok: true, items: [{ id: 'grn-1' }] });
    expect(spy).toHaveBeenCalledWith('/api/facilities/fac%2F1/grns?page=1&limit=500&status=OPEN');
  });

  it('formats structured validation fieldErrors via api-response', async () => {
    vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'Validation failed',
          details: { fieldErrors: { status: ['Invalid status'] }, formErrors: [] },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const result = await fetchAllFacilityGrns('fac-1');

    expect(result).toEqual({
      ok: false,
      error: 'Validation failed: status: Invalid status',
    });
  });

  it('handles non-JSON HTML 502 responses safely without throwing SyntaxError', async () => {
    vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
      new Response('<html><body>502 Bad Gateway</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    const result = await fetchAllFacilityGrns('fac-1');

    expect(result).toEqual({
      ok: false,
      error: 'Server is temporarily unavailable. Please try again later.',
    });
  });

  it('uses fallbackError on empty 400 body and canonical message on empty 404 body', async () => {
    vi.spyOn(apiClient, 'requestWithAuth')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({}), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({}), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const badRequestResult = await fetchAllFacilityGrns('fac-1');
    expect(badRequestResult).toEqual({
      ok: false,
      error: 'Failed to load facility GRNs',
    });

    const notFoundResult = await fetchAllFacilityGrns('fac-1');
    expect(notFoundResult).toEqual({
      ok: false,
      error: 'The requested resource was not found.',
    });
  });

  it('stops on page 2 error and returns { ok: false, error }', async () => {
    vi.spyOn(apiClient, 'requestWithAuth')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: '1' }, { id: '2' }], total: 4 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const result = await fetchAllPaginatedItems<{ id: string }>(
      (page, limit) => `/api/test?page=${page}&limit=${limit}`,
      { pageLimit: 2 },
    );

    expect(result).toEqual({
      ok: false,
      error: 'Rate limit exceeded',
    });
  });
});
