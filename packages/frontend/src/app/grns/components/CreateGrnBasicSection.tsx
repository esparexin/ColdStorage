'use client';

import React from 'react';
import type { Commodity, Customer } from '@cold-storage/contracts';
import { MIN_HISTORICAL_DATE_YMD, toKolkataDateParts } from '@cold-storage/contracts';
import { Button, Input, Select } from '@/components/ui';
import type { useCustomerCombobox } from '../hooks/useCustomerCombobox';
import { CustomerCombobox } from './CustomerCombobox';
import styles from '../page.module.css';

interface CreateGrnBasicSectionProps {
  isEdit: boolean;
  isClosed: boolean;
  structuralLocked: boolean;
  createDate: string;
  onDateChange: (v: string) => void;
  dateError?: string;
  customerBox: ReturnType<typeof useCustomerCombobox>;
  customerId: string;
  customers: Customer[];
  customerError?: string;
  onAddCustomer: () => void;
  commodityId: string;
  commodities: Commodity[];
  onCommodityChange: (v: string) => void;
  commodityError?: string;
  onAddCommodity: () => void;
  grnNumber: string;
  onGrnNumberChange: (v: string) => void;
  onGrnBlur: () => void;
  grnNumberError?: string;
  lastCreatedGrn: string | null;
  suggestedGrnNumber: string;
  chamber: string;
  onChamberChange: (v: string) => void;
  chamberError?: string;
}

export function CreateGrnBasicSection({
  isEdit, isClosed, structuralLocked, createDate, onDateChange, dateError,
  customerBox, customerId, customers, customerError, onAddCustomer,
  commodityId, commodities, onCommodityChange, commodityError, onAddCommodity,
  grnNumber, onGrnNumberChange, onGrnBlur, grnNumberError, lastCreatedGrn, suggestedGrnNumber,
  chamber, onChamberChange, chamberError,
}: CreateGrnBasicSectionProps) {
  return (
    <section className={styles.formSection}>
      <div className={styles.sectionHeadingRow}>
        <p className={styles.sectionHeading}>Basic Information</p>
        {!isEdit && (
          <span className={styles.grnGuidance}>
            Last Created GRN: {lastCreatedGrn ?? '—'} · Next GRN: {suggestedGrnNumber || '—'}
          </span>
        )}
      </div>
      <div className={styles.formGrid}>
        <div className={styles.fieldGroup}>
          <label htmlFor="create-date" className={styles.fieldLabel}>Inward Date *</label>
          <input
            id="create-date" type="date" required disabled={isEdit || structuralLocked}
            min={MIN_HISTORICAL_DATE_YMD} max={toKolkataDateParts(new Date())?.ymd}
            value={createDate} onChange={(e) => onDateChange(e.target.value)}
            className={`${styles.fieldInput} ${dateError ? styles.inputError : ''} ${isEdit || structuralLocked ? styles.calculatedField : ''}`}
            aria-invalid={Boolean(dateError)}
            aria-describedby={dateError ? 'create-date-error' : undefined}
          />
          {dateError && <span id="create-date-error" className={styles.fieldErrorText} role="alert">{dateError}</span>}
        </div>
        <CustomerCombobox
          customerBox={customerBox} customerId={customerId} customers={customers}
          error={customerError} disabled={isEdit || structuralLocked}
          onAddCustomer={onAddCustomer}
        />
        <div className={styles.fieldGroup}>
          <Select
            id="create-commodity" label="Commodity" required disabled={isEdit || structuralLocked}
            value={commodityId} onChange={(e) => onCommodityChange(e.target.value)}
            error={commodityError}
            rightAction={!isEdit && !structuralLocked ? (
              <Button type="button" variant="ghost" size="sm" onClick={onAddCommodity}>+ Add</Button>
            ) : undefined}
          >
            <option value="">Select Commodity</option>
            {commodities.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
          </Select>
        </div>
        <div className={styles.fieldGroup}>
          <label htmlFor="create-gr-number" className={styles.fieldLabel}>GR Number *</label>
          <input
            id="create-gr-number" type="text" inputMode="numeric" required maxLength={4}
            disabled={isEdit} value={grnNumber} onChange={(e) => onGrnNumberChange(e.target.value)}
            onBlur={onGrnBlur} placeholder="Enter 4-digit GRN"
            className={`${styles.fieldInput} ${grnNumberError ? styles.inputError : ''} ${isEdit ? styles.calculatedField : ''}`}
            aria-invalid={Boolean(grnNumberError)}
            aria-describedby={grnNumberError ? 'create-gr-number-error' : undefined}
          />
          {grnNumberError && <span id="create-gr-number-error" className={styles.fieldErrorText} role="alert">{grnNumberError}</span>}
        </div>
        <div className={styles.fieldGroup}>
          <Input
            id="create-chamber" label="Chamber" type="text" required maxLength={20}
            disabled={isClosed} value={chamber} onChange={(e) => onChamberChange(e.target.value)}
            error={chamberError} placeholder="e.g. A or CH-01"
          />
        </div>
      </div>
    </section>
  );
}
