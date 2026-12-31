'use client';

import React, { useId, useMemo } from 'react';
import {
  resolveHybridAdjustableYears,
  type RentType, type YearlyHybridRateEntry, type YearlyHybridRates,
} from '@cold-storage/contracts';
import { Input } from '@/components/ui';
import styles from './HybridYearlyRateAdjustments.module.css';

export interface HybridYearlyRateAdjustmentsProps {
  rentType: RentType;
  inwardDate?: Date | string | null;
  operationalDate?: Date | string | null;
  completedRentThrough?: Date | string | null;
  excludePeriodKeys?: string[];
  lockedPeriodKeys?: string[];
  completedOnly?: boolean;
  baseSeasonalRate?: number | null;
  baseMonthlyRate?: number | null;
  value?: YearlyHybridRates;
  onChange: (next: YearlyHybridRates | undefined) => void;
  errors?: Record<string, string>;
  readOnly?: boolean;
  heading?: string;
}

function carriedText(r: ReturnType<typeof resolveHybridAdjustableYears>[number]) {
  const parts: string[] = [];
  if (r.hasSeasonal && !r.seasonLocked) parts.push(`Seasonal ₹${r.carriedSeasonalRate ?? '—'}`);
  if (r.hasMonthly && !r.monthlyLocked) parts.push(`Monthly ₹${r.carriedMonthlyRate ?? '—'}`);
  return parts.length > 0 ? `Carried: ${parts.join(' · ')}` : '';
}

export function HybridYearlyRateAdjustments(p: HybridYearlyRateAdjustmentsProps) {
  const baseId = useId();
  const adjustable = useMemo(() => {
    if (!p.inwardDate || !p.operationalDate) return [];
    const rows = resolveHybridAdjustableYears({
      rentType: p.rentType, inwardDate: p.inwardDate, operationalDate: p.operationalDate,
      completedRentThrough: p.completedRentThrough, excludePeriodKeys: p.excludePeriodKeys,
      lockedPeriodKeys: p.lockedPeriodKeys, completedOnly: p.completedOnly,
      baseSeasonalRate: p.baseSeasonalRate, baseMonthlyRate: p.baseMonthlyRate, yearlyHybridRates: p.value,
    });
    const hasLocked = (p.lockedPeriodKeys?.length ?? 0) > 0;
    return rows.filter((r, i) =>
      ((r.hasSeasonal && !r.seasonLocked) || (r.hasMonthly && !r.monthlyLocked)) &&
      (i > 0 || hasLocked || Boolean(p.value?.[r.year])),
    );
  }, [p.rentType, p.inwardDate, p.operationalDate, p.completedRentThrough, p.excludePeriodKeys, p.lockedPeriodKeys, p.completedOnly, p.baseSeasonalRate, p.baseMonthlyRate, p.value]);

  if (adjustable.length === 0) return null;

  const commitYear = (year: string, nextEntry?: YearlyHybridRateEntry) => {
    const next: YearlyHybridRates = { ...(p.value ?? {}) };
    if (!nextEntry) delete next[year];
    else next[year] = nextEntry;
    p.onChange(Object.keys(next).length > 0 ? next : undefined);
  };

  const handleToggle = (row: (typeof adjustable)[number], checked: boolean) => {
    if (!checked) return commitYear(row.year, undefined);
    const entry: YearlyHybridRateEntry = {};
    if (row.hasSeasonal && !row.seasonLocked && row.carriedSeasonalRate != null) entry.seasonalRate = row.carriedSeasonalRate;
    if (row.hasMonthly && !row.monthlyLocked && row.carriedMonthlyRate != null) entry.monthlyRate = row.carriedMonthlyRate;
    commitYear(row.year, entry);
  };

  const updateRate = (year: string, field: 'seasonalRate' | 'monthlyRate', raw: string) => {
    const parsed = raw.trim() === '' ? undefined : Number(raw);
    const cur = { ...(p.value?.[year] ?? {}) };
    if (parsed !== undefined && Number.isFinite(parsed) && parsed >= 0) cur[field] = parsed;
    else delete cur[field];
    commitYear(year, cur);
  };

  return (
    <div className={styles.container} role="region" aria-label={p.heading ?? 'Year-wise Hybrid rate adjustments'}>
      <div className={styles.headerRow}>
        <span className={styles.heading}>{p.heading ?? 'Year-Wise Rate Adjustments (Optional)'}</span>
        <span className={styles.carriedMeta}>Previous effective rates carry forward automatically until changed</span>
      </div>
      <div className={styles.yearList}>
        {adjustable.map((row) => {
          const checked = Boolean(p.value?.[row.year]);
          const checkboxId = `${baseId}-year-${row.year}`;
          return (
            <div key={row.year} className={styles.yearRow}>
              <label htmlFor={checkboxId} className={styles.toggleLabel}>
                <span className={styles.checkboxGroup}>
                  <input id={checkboxId} type="checkbox" checked={checked} disabled={p.readOnly} onChange={(e) => handleToggle(row, e.target.checked)} />
                  <span>{`Adjust ${row.year} rate`}</span>
                </span>
                {!checked && <span className={styles.carriedMeta}>{carriedText(row)}</span>}
              </label>
              {checked && (
                <div className={styles.inputsGrid}>
                  {row.hasSeasonal && !row.seasonLocked && (
                    <Input id={`${baseId}-${row.year}-seasonal`} label={`${row.year} Seasonal Rate (₹/bag)`} type="number" inputMode="decimal" step="0.01" min={0}
                      placeholder={String(row.carriedSeasonalRate ?? '')} value={p.value?.[row.year]?.seasonalRate ?? ''} readOnly={p.readOnly}
                      error={p.errors?.[`yearlyHybridRates.${row.year}.seasonalRate`]} onChange={(e) => updateRate(row.year, 'seasonalRate', e.target.value)} />
                  )}
                  {row.hasMonthly && !row.monthlyLocked && (
                    <Input id={`${baseId}-${row.year}-monthly`} label={`${row.year} Monthly Rate (₹/bag)`} type="number" inputMode="decimal" step="0.01" min={0}
                      placeholder={String(row.carriedMonthlyRate ?? '')} value={p.value?.[row.year]?.monthlyRate ?? ''} readOnly={p.readOnly}
                      error={p.errors?.[`yearlyHybridRates.${row.year}.monthlyRate`]} onChange={(e) => updateRate(row.year, 'monthlyRate', e.target.value)} />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
