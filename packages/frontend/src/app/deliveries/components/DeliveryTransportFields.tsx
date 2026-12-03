'use client';

import React from 'react';
import pageStyles from '../page.module.css';
import styles from './DeliveryTransportFields.module.css';

interface DeliveryTransportFieldsProps {
  createDate: string;
  setCreateDate: (v: string) => void;
  createVehicleNumber: string;
  setCreateVehicleNumber: (v: string) => void;
  createGpNumber: string;
  setCreateGpNumber: (v: string) => void;
  createDriverName: string;
  setCreateDriverName: (v: string) => void;
  createWeight: number | '';
  setCreateWeight: (v: number | '') => void;
  createRemarks: string;
  setCreateRemarks: (v: string) => void;
  fieldErrors?: Record<string, string>;
}

function ValidatedTransportInput(props: {
  id: string;
  label: string;
  type: 'date' | 'text';
  value: string;
  onChange: (val: string) => void;
  error?: string;
  maxLength?: number;
  placeholder?: string;
}) {
  const { id, label, type, value, onChange, error, maxLength, placeholder } = props;
  const errorId = `${id}-error`;
  return (
    <div className={pageStyles.fieldGroup}>
      <label htmlFor={id} className={pageStyles.fieldLabel}>
        {label}
      </label>
      <input
        id={id}
        type={type}
        required
        maxLength={maxLength}
        className={`${pageStyles.fieldInput} ${error ? styles.inputError : ''}`}
        placeholder={placeholder}
        value={value}
        aria-label={label}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error && (
        <span id={errorId} className={styles.fieldErrorText} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function DeliveryTransportFields({
  createDate, setCreateDate, createVehicleNumber, setCreateVehicleNumber,
  createGpNumber, setCreateGpNumber, createDriverName, setCreateDriverName,
  createWeight, setCreateWeight, createRemarks, setCreateRemarks, fieldErrors = {},
}: DeliveryTransportFieldsProps) {
  return (
    <>
      <div className={styles.formGrid3}>
        <ValidatedTransportInput
          id="delivery-date" label="Delivery Date *" type="date"
          value={createDate} error={fieldErrors.date} onChange={setCreateDate}
        />
        <ValidatedTransportInput
          id="delivery-vehicle" label="Vehicle Registration *" type="text" maxLength={15}
          placeholder="e.g. UP32AA1111" value={createVehicleNumber} error={fieldErrors.vehicleNumber}
          onChange={(v) => setCreateVehicleNumber(v.toUpperCase())}
        />
        <ValidatedTransportInput
          id="delivery-gp" label="Gate Pass (GP) # *" type="text" maxLength={50}
          placeholder="e.g. GP-0001" value={createGpNumber} error={fieldErrors.gpNumber}
          onChange={setCreateGpNumber}
        />
      </div>

      <div className={pageStyles.formGrid2}>
        <ValidatedTransportInput
          id="delivery-driver" label="Driver Name *" type="text" maxLength={100}
          placeholder="e.g. Ramesh Singh" value={createDriverName} error={fieldErrors.driverName}
          onChange={setCreateDriverName}
        />
        <div className={pageStyles.fieldGroup}>
          <label htmlFor="delivery-weight" className={pageStyles.fieldLabel}>
            Outward Weight (kg)
          </label>
          <input
            id="delivery-weight" type="number" step="0.01" min={0}
            className={pageStyles.fieldInput} placeholder="e.g. 2100" value={createWeight}
            onChange={(e) => setCreateWeight(e.target.value ? parseFloat(e.target.value) : '')}
          />
          <span className={styles.fieldHelpText}>Actual weight dispatched in this delivery</span>
        </div>
      </div>

      <div className={pageStyles.fieldGroup}>
        <label htmlFor="delivery-remarks" className={pageStyles.fieldLabel}>
          Remarks
        </label>
        <input
          id="delivery-remarks" type="text" maxLength={500} className={pageStyles.fieldInput}
          placeholder="Optional outward delivery notes" value={createRemarks}
          onChange={(e) => setCreateRemarks(e.target.value)}
        />
      </div>
    </>
  );
}
