'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Package } from 'lucide-react';
import {
  resolveEffectiveGrnRentType,
  type Commodity,
  type Grn,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { Badge, Button } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import { MergeBagTypeFields } from './MergeBagTypeFields';
import type { BagConfirmationValue } from './bagConfirmation.helper';
import { calculateMergeSourceRentSummary } from './mergeRentAssessment.helper';
import { resolveTransferRates } from './transferRentRates.helper';
import { formatGrnSeasonLabel } from './mergeSeasonDisplay.helper';
import styles from './InternalMovementModal.module.css';

export interface MergeSourceGrnCardProps {
  source: Grn;
  confirmation: BagConfirmationValue;
  onConfirmationChange: (patch: Partial<BagConfirmationValue>) => void;
  movementDate: string;
  submitting: boolean;
  commodityHamaliRate: number;
  targetGrnDate?: Date | string | null;
  summary?: RentSummaryDto | null;
  commodity?: Pick<Commodity, 'rates'> | null;
}

export function MergeSourceGrnCard({
  source,
  confirmation,
  onConfirmationChange,
  movementDate,
  submitting,
  commodityHamaliRate,
  targetGrnDate,
  summary,
  commodity,
}: MergeSourceGrnCardProps) {
  const [isCardExpanded, setIsCardExpanded] = useState(true);
  const [isBagTypeExpanded, setIsBagTypeExpanded] = useState(true);
  const sourceBags = source.closingBags ?? source.bags;
  const effectiveSourceRentType = useMemo(
    () => resolveEffectiveGrnRentType({ rentType: source.rentType, inwardDate: source.date, asOfDate: movementDate }),
    [source.rentType, source.date, movementDate],
  );
  const { seasonalRates, monthlyRates } = useMemo(
    () => resolveTransferRates(source, commodity),
    [source, commodity],
  );
  const effectiveRates = effectiveSourceRentType === 'Monthly' ? monthlyRates : seasonalRates;

  const rentCalc = useMemo(
    () =>
      calculateMergeSourceRentSummary({
        source, confirmation, movementDate, commodityHamaliRate, targetGrnDate, summary, commodity,
      }),
    [source, confirmation, movementDate, commodityHamaliRate, targetGrnDate, summary, commodity],
  );

  const isConfirmed = rentCalc.isConfirmed;
  const isDbCompositionLocked = Boolean(source.isCompositionVerified);

  return (
    <div className={styles.compactCard} id={`source-card-${source.id}`}>
      <div
        className={styles.cardHeader}
        style={{ cursor: 'pointer', userSelect: 'none', flexWrap: 'wrap', gap: 'var(--space-2)' }}
        onClick={() => setIsCardExpanded((prev) => !prev)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={isCardExpanded ? `Collapse GRN #${source.grnNumber}` : `Expand GRN #${source.grnNumber}`}
            style={{
              padding: 0,
              minWidth: 'auto',
              height: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              color: 'var(--color-text-secondary)',
            }}
          >
            {isCardExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </Button>
          <Package size={14} aria-hidden="true" />
          <span style={{ fontWeight: 'var(--font-bold)', color: 'var(--color-text-primary)' }}>
            Source GRN #{source.grnNumber}
          </span>
          <span style={{ color: 'var(--color-border)', userSelect: 'none' }}>|</span>
          <span style={{ fontWeight: 'var(--font-semibold)', textTransform: 'uppercase', color: 'var(--color-text-primary)', fontSize: 'var(--text-xs)' }}>
            {source.customerName || 'CUSTOMER'}
          </span>
          <span style={{ color: 'var(--color-border)', userSelect: 'none' }}>|</span>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
            <span>Inward:</span>
            <strong style={{ color: 'var(--color-text-primary)' }}>{formatDisplayDate(source.date)}</strong>
          </span>
          <span style={{ color: 'var(--color-border)', userSelect: 'none' }}>|</span>
          <Badge variant="primary">{sourceBags} Bags</Badge>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1-5)' }}>
          <Badge variant="neutral">{formatGrnSeasonLabel(source.date)}</Badge>
        </div>
      </div>

      {isCardExpanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-1)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--space-2)', fontSize: 'var(--text-xs)', background: 'var(--color-surface-1)', padding: 'var(--space-2)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)' }}>
            <div>
              <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Commodity / Chamber</span>
              <span style={{ fontWeight: 'var(--font-medium)' }}>{source.commodityName || '—'} (Ch. {source.chamber || '—'})</span>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Bag Classification</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', marginTop: 'var(--space-0-5)' }}>
                <Badge variant={isConfirmed ? 'success' : 'warning'}>
                  {isConfirmed ? `Confirmed: ${rentCalc.bagCountLabel}` : 'Awaiting Bag Confirmation'}
                </Badge>
              </span>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Active Subscription</span>
              <span style={{ fontWeight: 'var(--font-medium)' }}>{effectiveSourceRentType}</span>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-muted)', display: 'block' }}>Hamali Rate</span>
              <span style={{ fontWeight: 'var(--font-medium)' }}>{commodityHamaliRate > 0 ? `₹${commodityHamaliRate}/bag` : '—'}</span>
            </div>
          </div>

          {(!isDbCompositionLocked || rentCalc.isHybrid) && (
            <div
              style={{
                background: 'var(--color-surface-1)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                padding: 'var(--space-2)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  userSelect: 'none',
                  paddingBottom: isBagTypeExpanded ? 'var(--space-1-5)' : 0,
                  borderBottom: isBagTypeExpanded ? '1px solid var(--color-border)' : 'none',
                }}
                onClick={() => setIsBagTypeExpanded((prev) => !prev)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1-5)' }}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={isBagTypeExpanded ? `Collapse Bag Type for GRN #${source.grnNumber}` : `Expand Bag Type for GRN #${source.grnNumber}`}
                    style={{
                      padding: 0,
                      minWidth: 'auto',
                      height: 'auto',
                      display: 'inline-flex',
                      alignItems: 'center',
                      color: 'var(--color-text-secondary)',
                    }}
                  >
                    {isBagTypeExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </Button>
                  <span
                    style={{
                      fontSize: 'var(--text-xs)',
                      fontWeight: 'var(--font-bold)',
                      color: 'var(--color-text-primary)',
                    }}
                  >
                    Bag Configuration
                  </span>
                </div>
              </div>
              {isBagTypeExpanded && (
                <div style={{ marginTop: 'var(--space-1-5)' }}>
                  <MergeBagTypeFields
                    idPrefix={`source-${source.id}`}
                    value={confirmation}
                    onChange={onConfirmationChange}
                    totalMovedBags={sourceBags}
                    rentType={effectiveSourceRentType}
                    inwardDate={source.date}
                    movementDate={movementDate}
                    submitting={submitting}
                    rates={effectiveRates}
                    sourceBagType={source.bagType}
                    isConfirmed={isDbCompositionLocked}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
