import React from 'react';
import { Eye } from 'lucide-react';
import type { Grn } from '@cold-storage/contracts';
import { Badge, Button } from '@/components/ui';
import {
  canShowGrnStockMerge,
  formatReceivedSubtext,
  type MergeInInfo,
  resolveGrnStockStatus,
  resolveMovementType,
} from '../utils/grnStockMovementColumn.helper';

export function ReceivedBagsCell({ row }: { row: Grn }) {
  const sub = formatReceivedSubtext(row);
  return (
    <div style={{ textAlign: 'right' }}>
      <span style={{ fontWeight: 'var(--font-semibold)', fontVariantNumeric: 'tabular-nums' }}>
        {row.bags.toLocaleString('en-IN')}
      </span>
      {sub ? (
        <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          {sub}
        </span>
      ) : null}
    </div>
  );
}

export function MovementTypeBadge({
  row,
  mergeInMap,
}: {
  row: Grn;
  mergeInMap?: Map<string, MergeInInfo>;
}) {
  const res = resolveMovementType(row, mergeInMap);
  if (res.kind === 'none') {
    return <span style={{ color: 'var(--color-text-muted)' }}>—</span>;
  }
  const variant =
    res.kind === 'merge-out' || res.kind === 'merge-in'
      ? 'primary'
      : res.kind === 'transfer'
        ? 'warning'
        : 'neutral';
  return <Badge variant={variant}>{res.label}</Badge>;
}

export function GrnStockStatusBadge({ row }: { row: Grn }) {
  const stockStatus = resolveGrnStockStatus(row);
  return <Badge variant={stockStatus === 'CLOSED' ? 'neutral' : 'warning'}>{stockStatus}</Badge>;
}

export function GrnStockRowActions({
  row,
  onOpenMovement,
  onMerge,
  canMerge = false,
}: {
  row: Grn;
  onOpenMovement: (grn: Grn) => void;
  onMerge?: (grn: Grn) => void;
  canMerge?: boolean;
}) {
  const canShowMerge = Boolean(onMerge) && canShowGrnStockMerge(row, canMerge);
  return (
    <div style={{ display: 'flex', gap: 'var(--space-1)', justifyContent: 'flex-end' }}>
      <Button
        variant="secondary"
        size="sm"
        onClick={(e) => { e.stopPropagation(); onOpenMovement(row); }}
        title={`View GRN Stock Movement for ${row.grnNumber}`}
        aria-label={`View GRN Stock Movement for ${row.grnNumber}`}
        leftIcon={<Eye size={14} aria-hidden="true" />}
      >
        View
      </Button>
      {canShowMerge && onMerge && (
        <Button
          variant="outline"
          size="sm"
          onClick={(e) => { e.stopPropagation(); onMerge(row); }}
          title={`Merge GRNs into ${row.grnNumber}`}
          aria-label={`Merge GRNs into ${row.grnNumber}`}
        >
          Merge
        </Button>
      )}
    </div>
  );
}
