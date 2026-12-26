'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { DeliveryChallan, PaymentMode, RentSummaryDto } from '@cold-storage/contracts';
import { requestApiJson } from '@/lib/api-response';

interface UseCollectPaymentFormProps {
  account: RentSummaryDto;
  delivery?: DeliveryChallan | null;
  selectedFacilityId: string;
  consolidatedTotal?: number;
  onPaymentSuccess: (summary?: RentSummaryDto) => void;
}

import {
  buildCollectPaymentPayload, pendingCollection,
  calculatePendingAfterPayment,
  isCollectPaymentFormDirty,
  resolveTargetRemainingBalance,
  validateCollectPayment,
  type CollectPaymentFormValues,
} from './collectPayment.helper';

export {
  calculatePendingAfterPayment,
  isCollectPaymentFormDirty,
  validateCollectPayment,
  type CollectPaymentFormValues,
};

export function useCollectPaymentForm({
  account,
  delivery,
  selectedFacilityId,
  consolidatedTotal,
  onPaymentSuccess,
}: UseCollectPaymentFormProps) {
  const targetRemainingBalance = useMemo(
    () => resolveTargetRemainingBalance(account.remainingBalance, delivery, consolidatedTotal),
    [delivery, consolidatedTotal, account.remainingBalance],
  );

  const initialAmount = targetRemainingBalance > 0 ? targetRemainingBalance : '';
  const initialDate = useMemo(() => new Date().toISOString().split('T')[0], []);

  const [editableAmount, setCollectAmount] = useState<number | ''>(initialAmount);
  const collectAmount = delivery || consolidatedTotal != null ? initialAmount : editableAmount;
  const [collectMode, setCollectMode] = useState<PaymentMode>('Cash');
  const [collectDate, setCollectDate] = useState(initialDate);
  const [collectNotes, setCollectNotes] = useState('');
  const [upiReference, setUpiReference] = useState('');
  const [collectError, setCollectError] = useState<string | null>(null);
  const [collectSubmitting, setCollectSubmitting] = useState(false);

  const pending = useRef(new Map<string, string>());
  const submitting = useRef(false);
  useEffect(() => {
    setCollectAmount(targetRemainingBalance > 0 ? targetRemainingBalance : '');
  }, [targetRemainingBalance, delivery?.id, consolidatedTotal]);

  const pendingAfterPayment = useMemo(
    () => calculatePendingAfterPayment(targetRemainingBalance, collectAmount),
    [targetRemainingBalance, collectAmount],
  );

  const isDirty = useMemo(
    () =>
      isCollectPaymentFormDirty(
        {
          amount: collectAmount,
          mode: collectMode,
          date: collectDate,
          notes: collectNotes,
          upiReference,
        },
        {
          amount: initialAmount,
          mode: 'Cash',
          date: initialDate,
          notes: '',
          upiReference: '',
        },
      ),
    [collectAmount, initialAmount, collectMode, collectDate, initialDate, collectNotes, upiReference],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFacilityId || submitting.current) return;

    const validationError = validateCollectPayment(
      collectAmount,
      targetRemainingBalance,
      collectMode,
      upiReference,
    );
    if (validationError) {
      setCollectError(validationError);
      return;
    }

    submitting.current = true;
    setCollectSubmitting(true);
    setCollectError(null);

    try {
      const payload = buildCollectPaymentPayload({
        grnId: account.grnId, delivery, isConsolidated: consolidatedTotal != null,
        amountPaid: collectAmount, paymentMode: collectMode,
        paymentDate: collectDate, notes: collectNotes, upiReference,
      });
      const attempt = await pendingCollection(selectedFacilityId, payload, pending.current);
      const data = await requestApiJson<{
        payment: { receiptNumber: string };
        summary: RentSummaryDto;
      }>(`/api/facilities/${encodeURIComponent(selectedFacilityId)}/rent/collect`, {
        method: 'POST',
        jsonBody: { ...payload, idempotencyKey: attempt.idempotencyKey },
      });
      attempt.complete();
      onPaymentSuccess(data.summary);
    } catch (err: unknown) {
      setCollectError(err instanceof Error ? err.message : 'Failed to collect payment');
    } finally {
      submitting.current = false;
      setCollectSubmitting(false);
    }
  };

  return {
    targetRemainingBalance,
    pendingAfterPayment,
    collectAmount,
    setCollectAmount,
    collectMode,
    setCollectMode,
    collectDate,
    setCollectDate,
    collectNotes,
    setCollectNotes,
    upiReference,
    setUpiReference,
    collectError,
    collectSubmitting,
    isDirty,
    handleSubmit,
  };
}
