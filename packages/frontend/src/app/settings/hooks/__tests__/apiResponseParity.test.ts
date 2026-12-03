import { afterEach, describe, expect, it, vi } from 'vitest';
import * as apiClient from '../../../../lib/api-client';
import {
  formatApiErrorMessage,
  parseApiResponse,
  requestApiJson,
} from '../../../../lib/api-response';

describe('API response migration parity', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('FormData uploads (useLogoUpload, useImportExport)', () => {
    it('preserves multipart boundary by not forcing Content-Type: application/json', async () => {
      const spy = vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response(JSON.stringify({ asset: { id: 'asset-1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const formData = new FormData();
      formData.append('file', new Blob(['png-bytes'], { type: 'image/png' }), 'logo.png');

      const data = await requestApiJson<{ asset: { id: string } }>('/api/settings/logo', {
        method: 'POST',
        body: formData,
      });

      expect(data.asset.id).toBe('asset-1');
      const [, init] = spy.mock.calls[0];
      expect(init?.body).toBe(formData);
      expect((init?.headers as Headers).has('Content-Type')).toBe(false);
    });

    it('throws clean fallback error when upload endpoint returns malformed JSON', async () => {
      vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response('not-json', {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      const formData = new FormData();
      await expect(
        requestApiJson('/api/settings/logo', { method: 'POST', body: formData }),
      ).rejects.toThrow('Server is temporarily unavailable. Please try again later.');
    });
  });

  describe('JSON mutations (FacilityFormModal, users hooks)', () => {
    it('formats validation fieldErrors from 400 responses', async () => {
      vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: 'Validation failed',
            details: { fieldErrors: { code: ['Already exists'] }, formErrors: [] },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      await expect(
        requestApiJson('/api/facilities', { method: 'POST', jsonBody: { code: 'KNL-01' } }),
      ).rejects.toThrow('Validation failed: code: Already exists');
    });

    it('falls back safely on empty 409 conflict without throwing SyntaxError', async () => {
      vi.spyOn(apiClient, 'requestWithAuth').mockResolvedValueOnce(
        new Response('', { status: 409, headers: { 'Content-Type': 'application/json' } }),
      );

      await expect(
        requestApiJson('/api/users', { method: 'POST', jsonBody: { username: 'dup' } }),
      ).rejects.toThrow('A conflicting record already exists.');
    });
  });

  describe('CSV export error handling (useImportExport)', () => {
    it('extracts JSON error and falls back cleanly on malformed error body', async () => {
      const jsonErrRes = new Response(JSON.stringify({ error: 'Facility has no records' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
      const parsedJson = await parseApiResponse(jsonErrRes);
      expect(parsedJson.ok).toBe(false);
      if (!parsedJson.ok) {
        expect(formatApiErrorMessage(parsedJson)).toBe('Facility has no records');
      }

      const htmlErrRes = new Response('<html>Bad Gateway</html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      });
      const parsedHtml = await parseApiResponse(htmlErrRes);
      expect(parsedHtml.ok).toBe(false);
      if (!parsedHtml.ok) {
        expect(formatApiErrorMessage(parsedHtml)).toBe(
          'Server is temporarily unavailable. Please try again later.',
        );
      }
    });
  });
});
