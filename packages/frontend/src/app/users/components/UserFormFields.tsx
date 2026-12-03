'use client';

import React from 'react';
import type { Facility } from '@cold-storage/contracts';
import { Button } from '@/components/ui';
import styles from '../page.module.css';

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className={styles.fieldError} role="alert">
      {message}
    </p>
  );
}

interface UserTextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'tel' | 'email' | 'password';
  placeholder?: string;
  maxLength?: number;
  required?: boolean;
  fullWidth?: boolean;
  error?: string;
}

export function UserTextField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  maxLength,
  required = true,
  fullWidth = false,
  error,
}: UserTextFieldProps) {
  const labelId = `${id}-label`;
  const errorId = `${id}-error`;
  return (
    <div className={fullWidth ? styles.formGroupFull : styles.formGroup}>
      <label id={labelId} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        aria-labelledby={labelId}
        className={styles.formInput}
        type={type}
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        required={required}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}

interface FacilityFieldsetProps {
  facilities: Facility[];
  selectedIds: string[];
  error?: string;
  onToggle: (id: string) => void;
}

export function FacilityFieldset({ facilities, selectedIds, error, onToggle }: FacilityFieldsetProps) {
  return (
    <fieldset className={styles.formGroupFull}>
      <legend id="assign-facilities-legend">Assign Facilities (At least one required) *</legend>
      <div className={styles.checkboxGrid} role="group" aria-labelledby="assign-facilities-legend">
        {facilities.map((fac) => (
          <label key={fac.id} className={styles.checkboxItem}>
            <input type="checkbox" checked={selectedIds.includes(fac.id)} onChange={() => onToggle(fac.id)} />
            <span>
              {fac.name} ({fac.code})
            </span>
          </label>
        ))}
      </div>
      <FieldError id="assign-facilities-error" message={error} />
    </fieldset>
  );
}

interface UserModalFooterProps {
  submitId: string;
  formId: string;
  submitLabel: string;
  saving: boolean;
  onCancel: () => void;
}

export function UserModalFooter({
  submitId,
  formId,
  submitLabel,
  saving,
  onCancel,
}: UserModalFooterProps) {
  return (
    <>
      <Button variant="outline" onClick={onCancel} disabled={saving}>
        Cancel
      </Button>
      <Button
        id={submitId}
        type="submit"
        form={formId}
        variant="primary"
        disabled={saving}
        isLoading={saving}
      >
        {submitLabel}
      </Button>
    </>
  );
}
