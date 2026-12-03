'use client';

import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { formatDisplayDate } from '@/lib/date-format';
import lotStyles from './MergeLotCard.module.css';

interface MergeLotHeaderStripProps {
  title: string;
  customerName?: string | null;
  inwardDate: Date | string;
  bags: number;
  leadingIcon?: React.ReactNode;
  rightBadges: React.ReactNode;
  bordered?: boolean;
  isCardExpanded?: boolean;
  onToggleExpand?: () => void;
  expandAriaLabel?: string;
}

export function MergeLotHeaderStrip({
  title,
  customerName,
  inwardDate,
  bags,
  leadingIcon,
  rightBadges,
  bordered = false,
  isCardExpanded,
  onToggleExpand,
  expandAriaLabel,
}: MergeLotHeaderStripProps) {
  const rowClasses = [
    lotStyles.headerRow,
    bordered ? lotStyles.headerRowBordered : '',
    onToggleExpand ? lotStyles.headerClickable : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rowClasses} onClick={onToggleExpand}>
      <div className={lotStyles.headerLeft}>
        {onToggleExpand && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={expandAriaLabel}
            className={lotStyles.expandGhostBtn}
          >
            {isCardExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </Button>
        )}
        {leadingIcon}
        <span className={lotStyles.grnTitle}>{title}</span>
        {customerName && (
          <>
            <span className={lotStyles.divider}>|</span>
            <span className={lotStyles.customerUpper}>{customerName}</span>
          </>
        )}
        <span className={lotStyles.divider}>|</span>
        <span className={lotStyles.inwardMeta}>
          <span>Inward:</span>
          <strong className={lotStyles.inwardDateValue}>{formatDisplayDate(inwardDate)}</strong>
        </span>
        <span className={lotStyles.divider}>|</span>
        <Badge variant="primary">{bags} Bags</Badge>
      </div>
      <div className={lotStyles.headerRight}>{rightBadges}</div>
    </div>
  );
}
