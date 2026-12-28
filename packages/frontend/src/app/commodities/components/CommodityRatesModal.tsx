'use client';

import React, { useEffect, useState } from 'react';
import type { Commodity } from '@cold-storage/contracts';
import { Button, ConfirmDialog, FeedbackStates, Modal } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useCommodityRates } from '../hooks/useCommodityRates';
import {
  buildRatePayloads,
  EMPTY_RATES_DRAFT,
  formatRateChangeSummary,
  getLatestRateUpdatedAt,
  getRateMatrixRows,
  hasRatesChanged,
  hydrateRatesDraft,
  sanitizeRateDraftInput,
  toRatesFormState,
  validateRatesForm,
  type CommodityRatesDraftState,
} from './commodityRates.helper';
import { CommodityRatesMatrix } from './CommodityRatesMatrix';
import styles from '../page.module.css';

interface CommodityRatesModalProps {
  commodity: Commodity;
  onClose: () => void;
  onSaved: () => void;
}

export function CommodityRatesModal({ commodity, onClose, onSaved }: CommodityRatesModalProps) {
  const matrixRows = getRateMatrixRows(commodity);
  const { rates, loadedCommodityId, loading, error, retry, saving, saveRates } = useCommodityRates(commodity.id);
  const [form, setForm] = useState<CommodityRatesDraftState>(EMPTY_RATES_DRAFT);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm(EMPTY_RATES_DRAFT); setHydratedId(null); setFieldErrors({}); setModalError(null); setConfirmOpen(false); setSaved(false);
  }, [commodity.id]);

  useEffect(() => {
    if (loading || loadedCommodityId !== commodity.id) return;
    setForm(hydrateRatesDraft(rates) ?? EMPTY_RATES_DRAFT); setHydratedId(commodity.id);
  }, [commodity.id, loadedCommodityId, loading, rates]);

  const setField = (key: keyof CommodityRatesDraftState, raw: string) => {
    setForm((prev) => ({ ...prev, [key]: sanitizeRateDraftInput(raw, prev[key]) }));
    setFieldErrors((prev) => { if (!prev[key]) return prev; const next = { ...prev }; delete next[key]; return next; });
  };

  const parsedForm = toRatesFormState(form);
  const hasChanges = hydratedId === commodity.id && hasRatesChanged(rates, parsedForm);
  const changeSummary = hasChanges ? formatRateChangeSummary(rates, parsedForm) : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!hasChanges) return;
    const hamaliRate = commodity.isHamaliApplicable ? (commodity.hamaliRate ?? 0) : 0;
    const errors = validateRatesForm(parsedForm, hamaliRate);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setModalError(errors[Object.keys(errors)[0]]);
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    try {
      await saveRates(buildRatePayloads(parsedForm), getLatestRateUpdatedAt(rates));
      setConfirmOpen(false);
      setSaved(true);
    } catch (err: unknown) {
      setConfirmOpen(false);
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
      ) : hydratedId !== commodity.id ? (
        <FeedbackStates.Loading label="Loading rates…" />
      ) : (
        <form onSubmit={handleSubmit} className={styles.modalForm}>
          {modalError && <Banner message={modalError} id="rates-modal-error" />}
          <Banner
            variant="info"
            id="rates-applicability-notice"
            message="Rate updates apply to newly inwarded lots and future/next-season renewals. Current live/running seasons for already-inwarded lots remain locked at their agreed inward rate."
          />
          <CommodityRatesMatrix
            rows={matrixRows}
            form={form}
            fieldErrors={fieldErrors}
            saving={saving}
            onFieldChange={setField}
          />
          <div className={styles.modalFooter}>
            <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button id="save-rates-btn" type="submit" variant="primary" isLoading={saving} disabled={!hasChanges || saving}>
              {hasChanges ? 'Review & Save Rates' : 'No Changes'}
            </Button>
          </div>
          <ConfirmDialog
            isOpen={confirmOpen}
            title={`Confirm Price Update · ${commodity.name}`}
            confirmLabel="Confirm & Save"
            confirmVariant="primary"
            confirmId="confirm-rate-change-btn"
            cancelId="cancel-rate-change-btn"
            isBusy={saving}
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() => { void handleConfirmSave(); }}
            message={
              <div className={styles.modalForm}>
                <p className={styles.confirmIntro}>These changes apply only to newly inwarded lots and future renewals; historical rates and finalized bills stay preserved:</p>
                <ul className={styles.confirmList}>{changeSummary.map((line) => <li key={line} className={styles.confirmItem}>{line}</li>)}</ul>
              </div>
            }
          />
        </form>
      )}
    </Modal>
  );
}
