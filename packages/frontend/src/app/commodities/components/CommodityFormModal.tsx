'use client';

import React, { useState } from 'react';
import type { Commodity, SeasonDuration } from '@cold-storage/contracts';
import { Button, Modal } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { invalidateCache } from '@/lib/api-cache';
import { requestApiJson } from '@/lib/api-response';
import {
  buildCommodityMutationRequest,
  getInitialCommodityFormState,
  validateCommodityForm,
} from './commodityForm.helper';
import { CommodityFormFields } from './CommodityFormFields';
import styles from '../page.module.css';

interface CommodityFormModalProps {
  commodity?: Commodity | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function CommodityFormModal({ commodity, onClose, onSuccess }: CommodityFormModalProps) {
  const isEditing = Boolean(commodity);
  const initial = getInitialCommodityFormState(commodity);
  const [formName, setFormName] = useState(initial.name);
  const [seasonDuration, setSeasonDuration] = useState<SeasonDuration>(initial.seasonDuration);
  const [isHamaliApplicable, setIsHamaliApplicable] = useState(initial.isHamaliApplicable);
  const [hamaliRate, setHamaliRate] = useState<string>(initial.hamaliRate);
  const [formIsActive, setFormIsActive] = useState(initial.isActive);
  const [nameError, setNameError] = useState<string | null>(null);
  const [hamaliError, setHamaliError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setNameError(null);
    setHamaliError(null);

    const validation = validateCommodityForm({
      name: formName,
      isHamaliApplicable,
      hamaliRate,
    });
    if (!validation.ok) {
      if (validation.field === 'name') setNameError(validation.message);
      else setHamaliError(validation.message);
      setModalError(validation.message);
      return;
    }

    setSubmitting(true);
    try {
      const { url, method, body } = buildCommodityMutationRequest(commodity, {
        name: validation.name,
        seasonDuration,
        isHamaliApplicable,
        hamaliRate: validation.hamaliRate,
        isActive: formIsActive,
      });

      await requestApiJson(url, { method, jsonBody: body });
      invalidateCache('/api/commodities');
      onSuccess();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isEditing ? 'Edit Commodity' : 'Register New Commodity'}
      size="lg"
    >
      <form onSubmit={handleSubmit} className={styles.modalForm}>
        {modalError && <Banner message={modalError} id="commodity-modal-error" />}

        <CommodityFormFields
          formName={formName}
          onNameChange={(val) => {
            setFormName(val);
            if (nameError) setNameError(null);
          }}
          nameError={nameError}
          seasonDuration={seasonDuration}
          onSeasonDurationChange={setSeasonDuration}
          isHamaliApplicable={isHamaliApplicable}
          onHamaliApplicableChange={(checked) => {
            setIsHamaliApplicable(checked);
            if (hamaliError) setHamaliError(null);
            if (!checked) setHamaliRate('0');
          }}
          hamaliRate={hamaliRate}
          onHamaliRateChange={(val) => {
            setHamaliRate(val);
            if (hamaliError) setHamaliError(null);
          }}
          hamaliError={hamaliError}
          formIsActive={formIsActive}
          onIsActiveChange={setFormIsActive}
          submitting={submitting}
        />

        <div className={styles.modalFooter}>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button id="save-commodity-btn" type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Saving…' : isEditing ? 'Save Changes' : 'Register Commodity'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
