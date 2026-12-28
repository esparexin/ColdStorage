'use client';

import React from 'react';
import { MIN_HISTORICAL_DATE_YMD, toKolkataDateParts, type CommodityRate } from '@cold-storage/contracts';
import { Input } from '@/components/ui';
import { getActiveEffectiveYmd, getTodayKolkataYmd } from './commodityRates.helper';
import styles from '../page.module.css';

interface CommodityRateEffectiveSectionProps {
  rates: CommodityRate[];
  effectiveFromYmd: string;
  error?: string;
  saving: boolean;
  onEffectiveFromChange: (ymd: string) => void;
}

export function CommodityRateEffectiveSection({
  rates,
  effectiveFromYmd,
  error,
  saving,
  onEffectiveFromChange,
}: CommodityRateEffectiveSectionProps) {
  const todayYmd = getTodayKolkataYmd();
  const activeYmd = getActiveEffectiveYmd(rates);
  const historyRows = rates
    .flatMap((r) => (r.rateHistory ?? []).map((h) => ({
      rentType: r.rentType, version: h.version, smallRate: h.smallRate, bigRate: h.bigRate,
      fromYmd: toKolkataDateParts(h.effectiveFrom)?.ymd ?? '',
      toYmd: toKolkataDateParts(h.effectiveTo)?.ymd ?? undefined,
    })))
    .sort((a, b) => b.fromYmd.localeCompare(a.fromYmd));

  return (
    <div className={styles.rateSection}>
      <div className={styles.formGrid}>
        <Input
          id="rate-effective-from"
          label="Effective From *"
          type="date"
          min={MIN_HISTORICAL_DATE_YMD}
          max={todayYmd}
          required
          value={effectiveFromYmd}
          onChange={(e) => onEffectiveFromChange(e.target.value)}
          disabled={saving}
          error={error}
        />
        <div className={styles.formColumn}>
          <span className={styles.matrixRowTitle}>
            Active Since: {activeYmd ?? 'Not configured'}
          </span>
          <span className={styles.formHint}>
            Rates continue across years until explicitly updated. Choose a historical date (from {MIN_HISTORICAL_DATE_YMD}) to configure past rates without overwriting current active rates.
          </span>
        </div>
      </div>

      {historyRows.length > 0 && (
        <div className={styles.sectionField}>
          <p className={styles.rateSectionTitle}>Historical Rate Versions ({historyRows.length})</p>
          <ul className={styles.confirmList}>
            {historyRows.slice(0, 6).map((row) => (
              <li key={`${row.rentType}-${row.version}-${row.fromYmd}`} className={styles.formHint}>
                {row.rentType} v{row.version} ({row.fromYmd} → {row.toYmd ?? 'Present'}): S ₹{row.smallRate} / B ₹{row.bigRate}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
