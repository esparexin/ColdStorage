import { afterEach, describe, expect, it, vi } from 'vitest';
import * as apiClient from '../../../../lib/api-client';
import { requestApiJson } from '../../../../lib/api-response';
import { categorizeOutwardBags } from '../useGrnDeliveries';

describe('useGrnDeliveries helper', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('categorizeOutwardBags', () => {
    it('returns "Small" when only small bags are present', () => {
      expect(categorizeOutwardBags(50, 0)).toBe('Small');
      expect(categorizeOutwardBags(1, 0)).toBe('Small');
    });

    it('returns "Big" when only big bags are present', () => {
      expect(categorizeOutwardBags(0, 40)).toBe('Big');
      expect(categorizeOutwardBags(0, 1)).toBe('Big');
    });

    it('returns "Small & Big" when both small and big bags are present', () => {
      expect(categorizeOutwardBags(30, 20)).toBe('Small & Big');
      expect(categorizeOutwardBags(1, 1)).toBe('Small & Big');
    });

    it('defaults to "Small & Big" when neither is greater than zero', () => {
      expect(categorizeOutwardBags(0, 0)).toBe('Small & Big');
    });
  });

  describe('useGrnDeliveries API response parity', () => {
    it('returns parsed deliveries array on 200 JSON response', async () => {
      vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response(JSON.stringify({ deliveries: [{ id: 'del-1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const data = await requestApiJson<{ deliveries?: Array<{ id: string }> }>(
        '/api/facilities/fac-1/grns/grn-1/deliveries',
      );
      expect(data.deliveries).toEqual([{ id: 'del-1' }]);
    });

    it('extracts backend error message on non-OK JSON response', async () => {
      vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'GRN not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      await expect(
        requestApiJson('/api/facilities/fac-1/grns/grn-1/deliveries'),
      ).rejects.toThrow('GRN not found');
    });

    it('throws clean fallback error instead of SyntaxError on malformed JSON', async () => {
      vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response('<html>502 Bad Gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      await expect(
        requestApiJson('/api/facilities/fac-1/grns/grn-1/deliveries'),
      ).rejects.toThrow('Server is temporarily unavailable. Please try again later.');
    });
  });
});
