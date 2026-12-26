import { useEffect, useState } from 'react';
import { requestWithAuth } from '../../../lib/api-client';
import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { useRequestGuard } from '../../../hooks/useRequestGuard';

export interface UseLiveGrnValidationParams {
  facilityId: string;
  createGrnNumber: string;
  isEdit: boolean;
  fieldError?: string;
  setFieldErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}

function clearDuplicateGrnError(
  setFieldErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>,
) {
  setFieldErrors((prev) => {
    if (!prev.grnNumber?.includes('already exists')) return prev;
    const rest = { ...prev };
    delete rest.grnNumber;
    return rest;
  });
}

export function useLiveGrnValidation({
  facilityId,
  createGrnNumber,
  isEdit,
  fieldError,
  setFieldErrors,
}: UseLiveGrnValidationParams) {
  const [isCheckingGrn, setIsCheckingGrn] = useState(false);
  const beginRequest = useRequestGuard();

  const trimmed = createGrnNumber.trim();
  const validationTarget = !isEdit && facilityId && trimmed.length === 4 ? `${facilityId}:${trimmed}` : '';
  const debouncedTarget = useDebouncedValue(validationTarget, DEFAULT_SEARCH_DEBOUNCE_MS);

  useEffect(() => {
    if (isEdit || !facilityId) {
      beginRequest();
      setIsCheckingGrn(false);
      return;
    }

    if (trimmed.length !== 4) {
      beginRequest();
      setIsCheckingGrn(false);
      clearDuplicateGrnError(setFieldErrors);
      return;
    }

    if (validationTarget !== debouncedTarget) {
      setIsCheckingGrn(true);
    }
  }, [isEdit, facilityId, trimmed.length, validationTarget, debouncedTarget, beginRequest, setFieldErrors]);

  useEffect(() => {
    if (!validationTarget || debouncedTarget !== validationTarget) {
      return;
    }

    const isCurrent = beginRequest();
    const controller = new AbortController();
    setIsCheckingGrn(true);

    requestWithAuth(
      `/api/facilities/${encodeURIComponent(facilityId)}/grns?grnNumber=${encodeURIComponent(trimmed)}&limit=1&includeCounts=false`,
      { signal: controller.signal },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: Array<{ grnNumber: string }> } | null) => {
        if (!isCurrent()) return;
        setIsCheckingGrn(false);
        if (!data) return;
        const exists = (data.items ?? []).some((item) => item.grnNumber === trimmed);
        if (exists) {
          setFieldErrors((prev) => ({
            ...prev,
            grnNumber: `GRN '${trimmed}' already exists for this facility.`,
          }));
        } else {
          clearDuplicateGrnError(setFieldErrors);
        }
      })
      .catch((err: unknown) => {
        if (!isCurrent()) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setIsCheckingGrn(false);
      });

    return () => {
      beginRequest();
      controller.abort();
      setIsCheckingGrn(false);
    };
  }, [debouncedTarget, validationTarget, facilityId, trimmed, beginRequest, setFieldErrors]);

  const handleGrnBlur = () => {
    if (isEdit) return;
    const trimmed = createGrnNumber.trim();
    if (trimmed.length > 0 && trimmed.length < 4) {
      setFieldErrors((prev) => ({
        ...prev,
        grnNumber: 'GRN must be exactly 4 digits (numbers only)',
      }));
    }
  };

  const isGrnInvalid = isGrnInvalidState({
    createGrnNumber,
    isEdit,
    fieldError,
    isCheckingGrn,
  });

  return {
    isCheckingGrn,
    isGrnInvalid,
    handleGrnBlur,
  };
}

export function isGrnInvalidState(params: {
  createGrnNumber: string;
  isEdit: boolean;
  fieldError?: string;
  isCheckingGrn: boolean;
}): boolean {
  if (params.isEdit) return false;
  return (
    params.createGrnNumber.trim().length !== 4 ||
    Boolean(params.fieldError) ||
    params.isCheckingGrn
  );
}

export function formatGrnDuplicateError(grnNumber: string): string {
  return `GRN '${grnNumber.trim()}' already exists for this facility.`;
}

export function isDuplicateGrnError(message: string): boolean {
  const lower = message.toLowerCase();
  const isDuplicatePhrase = message.includes('already exists') || lower.includes('duplicate key') || message.includes('E11000');
  return (
    isDuplicatePhrase &&
    (message.includes('GRN') || lower.includes('grn') || message.includes('facilityId_1_grnNumber_1'))
  );
}
