'use client';

import React, { useEffect, useState } from 'react';
import type { Commodity } from '@cold-storage/contracts';
import { Button, DataTable, FeedbackStates, Input, Modal } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useCommodityRates } from '../hooks/useCommodityRates';
import {
  buildRatePayloads,
  EMPTY_RATES_DRAFT,
  hydrateRatesDraft,
  sanitizeRateDraftInput,
  toRatesFormState,
  validateRatesForm,
  type CommodityRatesDraftState,
} from './commodityRates.helper';
import styles from '../page.module.css';

interface CommodityRatesModalProps {
  commodity: Commodity;
  onClose: () => void;
  onSaved: () => void;
}

interface MatrixRow {
  title: string;
  subtitle: string;
  smallKey: 'seasonalSmall' | 'monthlySmall';
  smallId: string;
  smallAriaLabel: string;
  bigKey: 'seasonalBig' | 'monthlyBig';
  bigId: string;
  bigAriaLabel: string;
}

function getMatrixRows(commodity: Commodity): MatrixRow[] {
  return [
    {
      title: 'Seasonal Subscription',
      subtitle: commodity.seasonDuration === 'Seasonal_3M' ? '3 Months (₹/bag)' : 'March–December (₹/bag)',
      smallKey: 'seasonalSmall',
      smallId: 'rate-seasonal-small',
      smallAriaLabel: 'Seasonal Small-Bag Rate (₹/bag)',
      bigKey: 'seasonalBig',
      bigId: 'rate-seasonal-big',
      bigAriaLabel: 'Seasonal Big-Bag Rate (₹/bag)',
    },
    {
      title: 'Monthly Subscription',
      subtitle: 'Per month (₹/bag/month)',
      smallKey: 'monthlySmall',
      smallId: 'rate-monthly-small',
      smallAriaLabel: 'Monthly Small-Bag Rate (₹/bag/month)',
      bigKey: 'monthlyBig',
      bigId: 'rate-monthly-big',
      bigAriaLabel: 'Monthly Big-Bag Rate (₹/bag/month)',
    },
  ];
}

export function CommodityRatesModal({ commodity, onClose, onSaved }: CommodityRatesModalProps) {
  const matrixRows = getMatrixRows(commodity);
  const { rates, loading, error, retry, saving, saveRates } = useCommodityRates(commodity.id);
  const [form, setForm] = useState<CommodityRatesDraftState>(EMPTY_RATES_DRAFT);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [modalError, setModalError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Fresh state per commodity so switching rows never shows stale values.
  useEffect(() => {
    setForm(EMPTY_RATES_DRAFT);
    setFieldErrors({});
    setModalError(null);
    setSaved(false);
  }, [commodity.id]);

  useEffect(() => {
    if (loading) return;
    const hydrated = hydrateRatesDraft(rates);
    if (hydrated) setForm(hydrated);
  }, [rates, loading]);

  const setField = (key: keyof CommodityRatesDraftState, raw: string) => {
    setForm((prev) => ({ ...prev, [key]: sanitizeRateDraftInput(raw, prev[key]) }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const parsedForm = toRatesFormState(form);
    const hamaliRate = commodity.isHamaliApplicable ? (commodity.hamaliRate ?? 0) : 0;
    const errors = validateRatesForm(parsedForm, hamaliRate);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setModalError(errors[Object.keys(errors)[0]]);
      return;
    }
    try {
      await saveRates(buildRatePayloads(parsedForm));
      setSaved(true);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Failed to save rates');
    }
  };

  return (
    <Modal isOpen onClose={saved ? onSaved : onClose} title={`Price Controller Rates: ${commodity.name}`} size="md">
      {loading ? (
        <FeedbackStates.Loading label="Loading rates…" />
      ) : error ? (
        <FeedbackStates.Error title="Failed to load rates" message={error} onRetry={retry} />
      ) : saved ? (
        <div className={styles.modalForm}>
          <Banner
            variant="success"
            id="rates-saved-confirmation"
            message={`Rates saved for ${commodity.name}.`}
          />
          <div className={styles.modalFooter}>
            <Button variant="primary" onClick={onSaved}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={styles.modalForm}>
          {modalError && <Banner message={modalError} id="rates-modal-error" />}
          <Banner
            variant="info"
            id="rates-applicability-notice"
            message="Rate updates apply to newly inwarded lots and future/next-season renewals. Current live/running seasons for already-inwarded lots remain locked at their agreed inward rate."
          />
          <div className={styles.matrixContainer}>
            <DataTable
              columns={[
                {
                  key: 'subscription',
                  header: 'Subscription',
                  render: (row) => (
                    <div>
                      <div className={styles.matrixRowTitle}>{row.title}</div>
                      <div className={styles.matrixRowSubtitle}>{row.subtitle}</div>
                    </div>
                  ),
                },
                {
                  key: 'small',
                  header: 'Small Bag',
                  align: 'center',
                  render: (row) => (
                    <Input
                      id={row.smallId}
                      aria-label={row.smallAriaLabel}
                      type="text"
                      inputMode="decimal"
                      required
                      value={form[row.smallKey]}
                      onChange={(e) => setField(row.smallKey, e.target.value)}
                      placeholder="e.g. 10"
                      disabled={saving}
                      error={fieldErrors[row.smallKey]}
                    />
                  ),
                },
                {
                  key: 'big',
                  header: 'Big Bag',
                  align: 'center',
                  render: (row) => (
                    <Input
                      id={row.bigId}
                      aria-label={row.bigAriaLabel}
                      type="text"
                      inputMode="decimal"
                      required
                      value={form[row.bigKey]}
                      onChange={(e) => setField(row.bigKey, e.target.value)}
                      placeholder="e.g. 12"
                      disabled={saving}
                      error={fieldErrors[row.bigKey]}
                    />
                  ),
                },
              ]}
              rows={matrixRows}
              rowKey={(row) => row.title}
              caption="Price Controller Rates Matrix"
            />
          </div>
          <div className={styles.modalFooter}>
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button id="save-rates-btn" type="submit" variant="primary" isLoading={saving}>
              Save Rates
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
