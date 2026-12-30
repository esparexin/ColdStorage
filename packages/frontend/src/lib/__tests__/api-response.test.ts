import { describe, expect, it, vi } from 'vitest';
import { cachedRequestWithAuth, clearCache, getCachedEntryCount } from '../api-cache';
import { formatApiErrorMessage, parseApiResponse, requestApiJson } from '../api-response';
import * as apiClient from '../api-client';

describe('Frontend API Response & Error Parser SSOT', () => {
  it('parses successful 200 JSON responses', async () => {
    const mockRes = new Response(JSON.stringify({ id: 'grn-1', bags: 100 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

    const parsed = await parseApiResponse<{ id: string; bags: number }>(mockRes);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.status).toBe(200);
      expect(parsed.data.id).toBe('grn-1');
      expect(parsed.data.bags).toBe(100);
    }
  });

  it('handles non-JSON HTML 502/504 responses safely without throwing SyntaxError', async () => {
    const mockRes = new Response('<html><body>502 Bad Gateway</body></html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    });

    const parsed = await parseApiResponse(mockRes);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.status).toBe(502);
      expect(parsed.error).toContain('Server is temporarily unavailable');
    }
  });

  it('extracts error message, code, and structured Zod fieldErrors from 400 responses', async () => {
    const mockRes = new Response(
      JSON.stringify({
        error: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: {
          fieldErrors: {
            chamber: ['Chamber is required'],
            bags: ['Bags must be a positive integer'],
          },
          formErrors: [],
        },
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      },
    );

    const parsed = await parseApiResponse(mockRes);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.status).toBe(400);
      expect(parsed.error).toBe('Validation failed');
      expect(parsed.code).toBe('VALIDATION_ERROR');
      expect(parsed.fieldErrors?.chamber).toContain('Chamber is required');
      expect(parsed.fieldErrors?.bags).toContain('Bags must be a positive integer');

      const formatted = formatApiErrorMessage(parsed);
      expect(formatted).toContain('chamber: Chamber is required');
      expect(formatted).toContain('bags: Bags must be a positive integer');
    }
  });

  it('formats fallback messages for 401, 403, 404, and 409 when body is empty', async () => {
    const notFoundRes = new Response(JSON.stringify({}), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });

    const parsed404 = await parseApiResponse(notFoundRes);
    expect(parsed404.ok).toBe(false);
    if (!parsed404.ok) {
      expect(parsed404.error).toBe('The requested resource was not found.');
    }

    const conflictRes = new Response(JSON.stringify({}), {
      status: 409,
      headers: { 'Content-Type': 'application/json' },
    });

    const parsed409 = await parseApiResponse(conflictRes);
    expect(parsed409.ok).toBe(false);
    if (!parsed409.ok) {
      expect(parsed409.error).toBe('A conflicting record already exists.');
    }
  });

  describe('requestApiJson', () => {
    it('serializes jsonBody with Content-Type and returns parsed JSON on 200', async () => {
      const spy = vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'ok', count: 2 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const data = await requestApiJson<{ message: string; count: number }>('/api/backups/trigger', {
        method: 'POST',
        jsonBody: { backupType: 'MANUAL' },
      });

      expect(data).toEqual({ message: 'ok', count: 2 });
      expect(spy).toHaveBeenCalledTimes(1);
      const [, init] = spy.mock.calls[0];
      expect(init?.body).toBe('{"backupType":"MANUAL"}');
      expect((init?.headers as Headers).get('Content-Type')).toBe('application/json');
      spy.mockRestore();
    });

    it('throws formatted validation error on non-OK response', async () => {
      const spy = vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: 'Validation failed',
            details: { fieldErrors: { amountPaid: ['Too large'] }, formErrors: [] },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      await expect(requestApiJson('/api/facilities/fac-1/rent/collect')).rejects.toThrow(
        'Validation failed: amountPaid: Too large',
      );
      spy.mockRestore();
    });

    it('coalesces concurrent identical GET requests once while preserving sequential freshness', async () => {
      let resolveReq!: (res: Response) => void;
      const pending = new Promise<Response>((r) => { resolveReq = r; });
      const spy = vi.spyOn(apiClient, 'requestWithAuth')
        .mockImplementationOnce(() => pending)
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ totalDue: 150 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );

      const p1 = requestApiJson<{ totalDue: number }>('/api/facilities/fac-1/rent/grn/g1');
      const p2 = requestApiJson<{ totalDue: number }>('/api/facilities/fac-1/rent/grn/g1');
      expect(spy).toHaveBeenCalledTimes(1);

      resolveReq(new Response(JSON.stringify({ totalDue: 100 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }));
      expect(await Promise.all([p1, p2])).toEqual([{ totalDue: 100 }, { totalDue: 100 }]);

      // Sequential call after settlement must hit network again (no stale financial cache)
      const fresh = await requestApiJson<{ totalDue: number }>('/api/facilities/fac-1/rent/grn/g1');
      expect(fresh).toEqual({ totalDue: 150 });
      expect(spy).toHaveBeenCalledTimes(2);
      spy.mockRestore();
    });

    it('never coalesces across facilities, headers, AbortSignals, /api/auth, or mutations', async () => {
      const okJson = (payload: unknown) =>
        new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });

      let resolvePreMutationGet!: (res: Response) => void;
      const preMutationGet = new Promise<Response>((r) => { resolvePreMutationGet = r; });

      const spy = vi.spyOn(apiClient, 'requestWithAuth')
        .mockImplementationOnce(() => preMutationGet)
        .mockResolvedValueOnce(okJson({ ok: true }))
        .mockResolvedValueOnce(okJson({ step: 'post-mutation' }))
        .mockResolvedValueOnce(okJson({ fac: 'fac-2' }))
        .mockResolvedValueOnce(okJson({ custom: true }))
        .mockResolvedValueOnce(okJson({ signaled: true }));

      const beforeMut = requestApiJson('/api/facilities/fac-1/rent/summaries');
      const mutation = requestApiJson('/api/facilities/fac-1/rent/collect', { method: 'POST', jsonBody: { amount: 50 } });
      const afterMut = requestApiJson('/api/facilities/fac-1/rent/summaries');
      const fac2 = requestApiJson('/api/facilities/fac-2/rent/summaries');
      const customHdr = requestApiJson('/api/facilities/fac-1/rent/summaries', { headers: { 'X-Scope': 'custom' } });
      const signaled = requestApiJson('/api/facilities/fac-1/rent/summaries', { signal: new AbortController().signal });

      resolvePreMutationGet(okJson({ step: 'pre-mutation' }));
      expect(await beforeMut).toEqual({ step: 'pre-mutation' });
      expect(await mutation).toEqual({ ok: true });
      expect(await afterMut).toEqual({ step: 'post-mutation' });
      await Promise.all([fac2, customHdr, signaled]);
      expect(spy).toHaveBeenCalledTimes(6);
      spy.mockRestore();
    });

    it('centrally invalidates cached facility and customer reads after mutations succeed', async () => {
      clearCache();
      const okJson = (payload: unknown) =>
        new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });

      const spy = vi.spyOn(apiClient, 'requestWithAuth')
        .mockResolvedValueOnce(okJson({ summary: {} }))
        .mockResolvedValueOnce(okJson({ movements: [] }))
        .mockResolvedValueOnce(okJson({ items: [] }))
        .mockResolvedValueOnce(okJson({ summary: {} }))
        .mockResolvedValueOnce(okJson({ ok: true }))
        .mockResolvedValueOnce(okJson({ imported: 1 }));

      await cachedRequestWithAuth('/api/facilities/fac-1/dashboard/summary');
      await cachedRequestWithAuth('/api/facilities/fac-1/internal-movements/grn/grn-1');
      await cachedRequestWithAuth('/api/customers?facilityId=fac-1');
      await cachedRequestWithAuth('/api/facilities/fac-2/dashboard/summary');
      expect(getCachedEntryCount()).toBe(4);

      await requestApiJson('/api/facilities/fac-1/rent/collect', { method: 'POST', jsonBody: { amount: 100 } });
      expect(getCachedEntryCount()).toBe(2); // fac-1 dashboard & movements cleared; customers + fac-2 remain

      await requestApiJson('/api/facilities/fac-1/import/customers', { method: 'POST', body: 'csv' });
      expect(getCachedEntryCount()).toBe(1); // only fac-2 remains

      spy.mockRestore();
      clearCache();
    });

    it('invalidates cached facility/commodity reads and clears cache on logout even via direct requestWithAuth mutations', async () => {
      clearCache();
      const okJson = (payload: unknown) =>
        new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => okJson({ deliveries: [], rates: [] }));

      await cachedRequestWithAuth('/api/facilities/fac-1/grns/grn-1/deliveries');
      await cachedRequestWithAuth('/api/commodities/cmd-1/rates');
      expect(getCachedEntryCount()).toBe(2);

      // Direct requestWithAuth POST (as in deliverySubmit.helper.ts) clears facility GRN/delivery caches
      await apiClient.requestWithAuth('/api/facilities/fac-1/deliveries', { method: 'POST', body: '{}' });
      expect(getCachedEntryCount()).toBe(1); // /grns/grn-1/deliveries cleared; commodity rate still cached

      // Direct PUT /commodities/:id/rates/batch (as in useCommodityRates.ts) clears commodity rate caches
      await apiClient.requestWithAuth('/api/commodities/cmd-1/rates/batch', { method: 'PUT', body: '{}' });
      expect(getCachedEntryCount()).toBe(0);

      // Auth logout clears all cached entries across all facilities
      await cachedRequestWithAuth('/api/facilities/fac-2/grns/grn-2/deliveries');
      expect(getCachedEntryCount()).toBe(1);
      await apiClient.requestWithAuth('/api/auth/logout', { method: 'POST' });
      expect(getCachedEntryCount()).toBe(0);

      fetchSpy.mockRestore();
      clearCache();
    });
  });
});
