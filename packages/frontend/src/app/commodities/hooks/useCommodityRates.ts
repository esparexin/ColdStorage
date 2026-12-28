'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CommodityRate } from '@cold-storage/contracts';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { requestWithAuth } from '@/lib/api-client';
import { cachedRequestWithAuth, invalidateCache } from '@/lib/api-cache';
import { formatApiErrorMessage, parseApiResponse, requestApiJson } from '@/lib/api-response';
import type { RateUpsertPayload } from '../components/commodityRates.helper';

/**
 * Price Controller administration for one commodity.
 * Lists active and inactive rows; upserts Seasonal + Monthly together so the
 * two subscription types can never drift out of sync.
 */
export function useCommodityRates(commodityId: string | null) {
  const [rates, setRates] = useState<CommodityRate[]>([]);
  const [loadedCommodityId, setLoadedCommodityId] = useState<string | null>(null);
  const [hamaliRate, setHamaliRate] = useState<number | null>(null);
  const [loading, setLoading] = useState(Boolean(commodityId));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const beginRequest = useRequestGuard();

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const fetchRates = useCallback(async () => {
    if (!commodityId) {
      setRates([]);
      setLoadedCommodityId(null);
      setHamaliRate(null);
      return;
    }
    setLoading(true);
    setError(null);
    const isCurrent = beginRequest();
    try {
      const res = await cachedRequestWithAuth(`/api/commodities/${encodeURIComponent(commodityId)}/rates`);
      const parsed = await parseApiResponse<{ items?: CommodityRate[]; hamaliRate?: number }>(res);
      if (!parsed.ok) {
        throw new Error(formatApiErrorMessage(parsed));
      }
      const data = parsed.data;
      if (!isCurrent()) return;
      setRates(data.items ?? []);
      setLoadedCommodityId(commodityId);
      setHamaliRate(typeof data.hamaliRate === 'number' ? data.hamaliRate : null);
    } catch (e) {
      if (!isCurrent()) return;
      setRates([]);
      setLoadedCommodityId(commodityId);
      setHamaliRate(null);
      setError(e instanceof Error ? e.message : 'Failed to load rates');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [commodityId, beginRequest]);

  useEffect(() => {
    void fetchRates();
  }, [fetchRates, attempt]);

  const saveRates = useCallback(
    async (payloads: RateUpsertPayload[], expectedUpdatedAt?: string): Promise<void> => {
      if (!commodityId) throw new Error('No commodity selected');
      setSaving(true);
      try {
        const batchRes = await requestWithAuth(
          `/api/commodities/${encodeURIComponent(commodityId)}/rates/batch`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rates: payloads, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
          },
        );
        const batchParsed = await parseApiResponse(batchRes);
        if (batchParsed.ok) {
          invalidateCache('/api/commodities');
          await fetchRates();
          return;
        }
        if (batchParsed.status !== 404) {
          throw new Error(formatApiErrorMessage(batchParsed));
        }
        for (const payload of payloads) {
          const rowUpdated = rates.find((r) => r.rentType === payload.rentType)?.updatedAt;
          const rowExp = rowUpdated ? new Date(rowUpdated).toISOString() : expectedUpdatedAt;
          await requestApiJson(`/api/commodities/${encodeURIComponent(commodityId)}/rates`, {
            method: 'PUT',
            jsonBody: rowExp ? { ...payload, expectedUpdatedAt: rowExp } : payload,
          });
        }
        invalidateCache('/api/commodities');
        await fetchRates();
      } finally {
        setSaving(false);
      }
    },
    [commodityId, fetchRates, rates],
  );

  return { rates, loadedCommodityId, hamaliRate, loading, error, retry, saving, saveRates };
}
