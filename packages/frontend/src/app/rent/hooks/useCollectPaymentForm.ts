'use client';

import { useEffect, useMemo, useState } from 'react';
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
  buildCollectPaymentPayload,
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

  // Sync amount when target delivery or consolidatedTotal changes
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
    if (!selectedFacilityId) return;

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

    setCollectSubmitting(true);
    setCollectError(null);

    try {
      const data = await requestApiJson<{
        payment: { receiptNumber: string };
        summary: RentSummaryDto;
      }>(`/api/facilities/${encodeURIComponent(selectedFacilityId)}/rent/collect`, {
        method: 'POST',
        jsonBody: buildCollectPaymentPayload({
          grnId: account.grnId,
          delivery,
          isConsolidated: consolidatedTotal != null,
          amountPaid: collectAmount,
          paymentMode: collectMode,
          paymentDate: collectDate,
          notes: collectNotes,
          upiReference,
        }),
      });

      onPaymentSuccess(data.summary);
    } catch (err: unknown) {
      setCollectError(err instanceof Error ? err.message : 'Failed to collect payment');
    } finally {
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
