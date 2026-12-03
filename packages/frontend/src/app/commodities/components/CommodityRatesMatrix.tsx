'use client';

import React from 'react';
import { DataTable, Input } from '@/components/ui';
import type { CommodityRatesDraftState, RateMatrixRow } from './commodityRates.helper';
import styles from '../page.module.css';

interface CommodityRatesMatrixProps {
  rows: RateMatrixRow[];
  form: CommodityRatesDraftState;
  fieldErrors: Record<string, string>;
  saving: boolean;
  onFieldChange: (key: keyof CommodityRatesDraftState, raw: string) => void;
}

export function CommodityRatesMatrix({
  rows,
  form,
  fieldErrors,
  saving,
  onFieldChange,
}: CommodityRatesMatrixProps) {
  return (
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
                onChange={(e) => onFieldChange(row.smallKey, e.target.value)}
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
                onChange={(e) => onFieldChange(row.bigKey, e.target.value)}
                placeholder="e.g. 12"
                disabled={saving}
                error={fieldErrors[row.bigKey]}
              />
            ),
          },
        ]}
        rows={rows}
        rowKey={(row) => row.title}
        caption="Price Controller Rates Matrix"
      />
    </div>
  );
}
