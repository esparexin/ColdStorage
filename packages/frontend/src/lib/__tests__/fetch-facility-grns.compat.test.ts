import { afterEach, describe, expect, it, vi } from 'vitest';
import * as apiClient from '../api-client';
import { fetchAllFacilityGrns, fetchAllPaginatedItems } from '../fetch-facility-grns';

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('fetch-facility-grns pagination limit compatibility & safety', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back once to limit=100 on page 1 max(100) validation 400 and deduplicates page-shift rows', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: `grn-${i + 1}` }));
    const page2 = [{ id: 'grn-100' }, { id: 'grn-101' }, { id: 'grn-102' }];
    const spy = vi
      .spyOn(apiClient, 'requestWithAuth')
      .mockResolvedValueOnce(
        jsonRes({ error: 'Invalid query parameters', details: { formErrors: [], fieldErrors: { limit: ['Number must be less than or equal to 100'] } } }, 400),
      )
      .mockResolvedValueOnce(jsonRes({ items: page1, total: 103 }))
      .mockResolvedValueOnce(jsonRes({ items: page2, total: 103 }));

    const result = await fetchAllFacilityGrns('fac-1', { status: 'OPEN' });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.items).toHaveLength(102);
      expect(result.items[0]).toEqual({ id: 'grn-1' });
      expect(result.items[101]).toEqual({ id: 'grn-102' });
    }
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy).toHaveBeenNthCalledWith(1, '/api/facilities/fac-1/grns?page=1&limit=500&status=OPEN');
    expect(spy).toHaveBeenNthCalledWith(2, '/api/facilities/fac-1/grns?page=1&limit=100&status=OPEN');
    expect(spy).toHaveBeenNthCalledWith(3, '/api/facilities/fac-1/grns?page=2&limit=100&status=OPEN');
  });

  it('does not retry unrelated 400, 401, 403, 500, or network errors', async () => {
    const spy = vi
      .spyOn(apiClient, 'requestWithAuth')
      .mockResolvedValueOnce(jsonRes({ error: 'Invalid query parameters', details: { formErrors: [], fieldErrors: { status: ['Invalid status'] } } }, 400))
      .mockResolvedValueOnce(jsonRes({ error: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(jsonRes({ error: 'Forbidden' }, 403))
      .mockResolvedValueOnce(jsonRes({ error: 'Internal server error' }, 500))
      .mockRejectedValueOnce(new Error('Network down'));

    expect(await fetchAllFacilityGrns('fac-1')).toEqual({ ok: false, error: 'Invalid query parameters: status: Invalid status' });
    expect(await fetchAllFacilityGrns('fac-1')).toEqual({ ok: false, error: 'Unauthorized' });
    expect(await fetchAllFacilityGrns('fac-1')).toEqual({ ok: false, error: 'Forbidden' });
    expect(await fetchAllFacilityGrns('fac-1')).toEqual({ ok: false, error: 'Internal server error' });
    await expect(fetchAllFacilityGrns('fac-1')).rejects.toThrow('Network down');
    expect(spy).toHaveBeenCalledTimes(5);
  });

  it('caps fallback to one retry on limit=100 failure and does not retry on page > 1', async () => {
    const limitErr = { error: 'Invalid query parameters', details: { formErrors: [], fieldErrors: { limit: ['Number must be less than or equal to 100'] } } };
    const spy = vi
      .spyOn(apiClient, 'requestWithAuth')
      .mockResolvedValueOnce(jsonRes(limitErr, 400))
      .mockResolvedValueOnce(jsonRes({ error: 'Invalid query parameters', details: { formErrors: [], fieldErrors: { limit: ['Too large'] } } }, 400))
      .mockResolvedValueOnce(jsonRes({ items: Array.from({ length: 500 }, (_, i) => ({ id: `${i}` })), total: 600 }))
      .mockResolvedValueOnce(jsonRes(limitErr, 400));

    expect(await fetchAllFacilityGrns('fac-1')).toEqual({ ok: false, error: 'Invalid query parameters: limit: Too large' });
    expect(await fetchAllFacilityGrns('fac-1')).toEqual({ ok: false, error: 'Invalid query parameters: limit: Number must be less than or equal to 100' });
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it('fails closed when maxPages is reached before total records are fetched', async () => {
    vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(jsonRes({ items: [{ id: '1' }, { id: '2' }], total: 5 }));

    const result = await fetchAllPaginatedItems<{ id: string }>(
      (page, limit) => `/api/test?page=${page}&limit=${limit}`,
      { pageLimit: 2, maxPages: 1, fallbackError: 'Too many records' },
    );

    expect(result).toEqual({ ok: false, error: 'Too many records' });
  });
});
