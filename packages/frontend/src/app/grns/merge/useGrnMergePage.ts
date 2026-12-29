'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Commodity, Grn, InternalMovementRecord, RentPayment, RentSummaryDto } from '@cold-storage/contracts';
import { useFacility } from '@/context/FacilityContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useRequestGuard } from '@/hooks/useRequestGuard';
import { cachedRequestWithAuth, invalidateFacilityReadCaches } from '@/lib/api-cache';
import { parseApiResponse, requestApiJson } from '@/lib/api-response';
import { fetchAllFacilityGrns } from '@/lib/fetch-facility-grns';
import { buildMergePayload } from '../components/internalMovementPayload.helper';
import { findForwardMergeTarget } from '../components/mergeEligibility.helper';
import type { MergeExecuteHandler } from '../components/mergeExecutionPayload.helper';

/** Orchestrates facility GRN loading, initial target selection, and merge submission for the merge page. */
export function useGrnMergePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selectedFacilityId, availableFacilities } = useFacility();
  const { hasPermission } = usePermissions();
  const canMerge = hasPermission('grn:correct');
  const beginRequest = useRequestGuard();

  const [grns, setGrns] = useState<Grn[]>([]);
  const [commodities, setCommodities] = useState<Commodity[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergedTarget, setMergedTarget] = useState<Grn | null>(null);
  const [mergedMovement, setMergedMovement] = useState<InternalMovementRecord | null>(null);
  const [mergedPayment, setMergedPayment] = useState<RentPayment | null>(null);
  const [mergedPayments, setMergedPayments] = useState<RentPayment[]>([]);
  const [mergedTargetSummary, setMergedTargetSummary] = useState<RentSummaryDto | null>(null);

  const fetchMergeData = useCallback(async () => {
    if (!selectedFacilityId || !canMerge) {
      beginRequest();
      setGrns([]);
      setLoading(false);
      return;
    }
    const isCurrent = beginRequest();
    setLoading(true);
    setError(null);
    try {
      const [grnResult, commRes] = await Promise.all([
        fetchAllFacilityGrns(selectedFacilityId, { status: 'OPEN', includeCounts: false }),
        cachedRequestWithAuth('/api/commodities'),
      ]);
      const commData = await parseApiResponse<{ items?: Commodity[]; commodities?: Commodity[] }>(commRes);
      if (!isCurrent()) return;
      if (!grnResult.ok) throw new Error(grnResult.error);
      setGrns(grnResult.items);
      if (commData.ok) {
        setCommodities(commData.data.items ?? commData.data.commodities ?? []);
      }
    } catch (err: unknown) {
      if (!isCurrent()) return;
      setError(err instanceof Error ? err.message : 'Failed to load GRNs for merge');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [selectedFacilityId, canMerge, beginRequest]);

  useEffect(() => { void fetchMergeData(); }, [fetchMergeData]);

  const targetIdParam = searchParams.get('targetId');
  const sourceIdParam = searchParams.get('sourceId');

  const initialTargetGrn = useMemo(() => {
    if (targetIdParam) {
      const found = grns.find((g) => g.id === targetIdParam);
      if (found) return found;
    }
    if (sourceIdParam) {
      const sourceGrn = grns.find((g) => g.id === sourceIdParam);
      if (sourceGrn) {
        const forwardTarget = findForwardMergeTarget(sourceGrn, grns);
        if (forwardTarget) return forwardTarget;
      }
    }
    return grns[0] ?? null;
  }, [grns, targetIdParam, sourceIdParam]);

  const handleExecuteMerge: MergeExecuteHandler = async (...args) => {
    if (!selectedFacilityId || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const data = await requestApiJson<{
        targetGrn?: Grn;
        movement?: InternalMovementRecord;
        payment?: RentPayment;
        payments?: RentPayment[];
      }>(
        `/api/facilities/${encodeURIComponent(selectedFacilityId)}/internal-movements/merge`,
        { method: 'POST', jsonBody: buildMergePayload(...args) },
      );
      if (!data.targetGrn) throw new Error('GRN Merge failed');
      invalidateFacilityReadCaches(selectedFacilityId);
      const nextPayments = data.payments?.length ? data.payments : data.payment ? [data.payment] : [];
      setMergedTarget(data.targetGrn);
      setMergedMovement(data.movement ?? null);
      setMergedPayments(nextPayments);
      setMergedPayment(nextPayments[0] ?? null);
      try {
        const sum = await requestApiJson<RentSummaryDto>(`/api/facilities/${encodeURIComponent(selectedFacilityId)}/rent/grn/${encodeURIComponent(data.targetGrn.id)}`);
        setMergedTargetSummary(sum ?? null);
      } catch { setMergedTargetSummary(null); }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Internal Movement Merge failed');
    } finally {
      setSubmitting(false);
    }
  };

  const resetMerge = () => {
    setMergedTarget(null);
    setMergedMovement(null);
    setMergedPayment(null);
    setMergedPayments([]);
    setMergedTargetSummary(null);
    void fetchMergeData();
  };

  const currentFacilityName = availableFacilities.find((f) => f.id === selectedFacilityId)?.name || 'Facility';

  return {
    router,
    selectedFacilityId,
    canMerge,
    grns,
    commodities,
    loading,
    submitting,
    error,
    mergedTarget,
    mergedMovement,
    mergedPayment,
    mergedPayments,
    mergedTargetSummary,
    sourceIdParam,
    initialTargetGrn,
    currentFacilityName,
    handleExecuteMerge,
    resetMerge,
  };
}
