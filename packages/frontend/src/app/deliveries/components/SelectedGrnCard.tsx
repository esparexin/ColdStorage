'use client';

import React from 'react';
import { GitMerge } from 'lucide-react';
import type { BagType, Grn, GrnInventorySummary, OutwardBagCategory, RentSummaryDto } from '@cold-storage/contracts';
import { Badge, Button, Select } from '@/components/ui';
import { deriveSelectedGrnMeta } from '../hooks/eligibleGrn.helper';
import { formatGrnDate } from './EligibleGrnColumns';
import styles from './SelectedGrnCard.module.css';

interface SelectedGrnCardProps {
  grn: Grn;
  summary?: GrnInventorySummary | null;
  rentSummary?: RentSummaryDto | null;
  onChangeGrn: () => void;
  bagType?: BagType;
  bagCategory?: OutwardBagCategory;
  onBagTypeChange?: (bagType: BagType) => void;
  onBagCategoryChange?: (category: OutwardBagCategory) => void;
}

export function SelectedGrnCard({
  grn, summary, rentSummary, onChangeGrn, bagType, bagCategory, onBagTypeChange, onBagCategoryChange,
}: SelectedGrnCardProps) {
  const meta = deriveSelectedGrnMeta({
    grn, summary, rentSummary, bagType, bagCategory, hasTypeHandlers: Boolean(onBagTypeChange || onBagCategoryChange),
  });

  const staticDetails = [
    { label: 'Customer', value: grn.customerName },
    { label: 'Commodity / Ch', value: `${grn.commodityName} (Ch ${grn.chamber})` },
    { label: 'Storage Mark', value: grn.storageMark || grn.grnNumber },
    { label: 'Party Mark', value: grn.partyMark || '—' },
    { label: 'Total Stock', value: `${grn.bags.toLocaleString('en-IN')} bags` },
  ];

  return (
    <div className={styles.card} id="selected-grn-summary-card">
      <div className={styles.header}>
        <div className={styles.titleArea}>
          <strong className={styles.grnNumber}>{grn.grnNumber}</strong>
          <span className={styles.inwardDateBadge}>Inward: {formatGrnDate(grn.date)}</span>
          {meta.mergedDate && <Badge variant="primary">Merged Inward(Repacked): {formatGrnDate(meta.mergedDate)}</Badge>}
          <Badge variant="neutral">{grn.rentType}</Badge>
          {meta.mergedFrom && (
            <Badge variant="primary" icon={<GitMerge size={12} aria-hidden="true" />}>
              Includes GRN{meta.mergedFrom.includes(',') ? 's' : ''} {meta.mergedFrom}
            </Badge>
          )}
        </div>
        <Button id="change-selected-grn-btn" type="button" variant="outline" size="sm" onClick={onChangeGrn}>
          Change GRN
        </Button>
      </div>

      <div className={styles.detailsGrid}>
        {staticDetails.map((d) => (
          <div key={d.label} className={styles.detailItem}>
            <span className={styles.detailLabel}>{d.label}</span>
            <span className={styles.detailValue}>{d.value}</span>
          </div>
        ))}
        <div className={styles.detailItem}>
          <span className={styles.detailLabel}>Total Available Stock</span>
          <strong className={styles.detailValue} style={{ color: 'var(--color-success-text)', fontSize: 'var(--text-sm)' }}>
            {meta.availableBags.toLocaleString('en-IN')} bags
          </strong>
        </div>

        {meta.hasTypeSelection ? (
          <div className={styles.detailItem}>
            <Select
              id="delivery-bag-type-select"
              label="Bag Type"
              value={meta.isHybrid ? 'Hybrid' : 'S/B'}
              onChange={(e) => {
                const val = e.target.value as BagType;
                if (onBagTypeChange) onBagTypeChange(val);
                if (onBagCategoryChange) onBagCategoryChange(val as OutwardBagCategory);
              }}
            >
              <option value="S/B">Small &amp; Big (S/B)</option>
              <option value="Hybrid">Hybrid</option>
            </Select>
          </div>
        ) : (
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Bag Type</span>
            <span className={styles.detailValue}><Badge variant="neutral">{meta.displayBagType}</Badge></span>
          </div>
        )}
        {meta.mergedFrom && (
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Source Traceability</span>
            <span className={styles.detailValue} style={{ color: 'var(--color-primary-text)', fontWeight: 'var(--font-semibold)' }}>
              Includes GRN{meta.mergedFrom.includes(',') ? 's' : ''} {meta.mergedFrom}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
