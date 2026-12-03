'use client';

import React from 'react';
import type { Grn } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import { formatGrnSeasonLabel } from './mergeSeasonDisplay.helper';
import styles from './DestinationGrnCombobox.module.css';

interface DestinationGrnDropdownProps {
  term: string;
  query: string;
  matches: Grn[];
  highlightIdx: number;
  targetGrnId: string;
  onSelect: (id: string) => void;
}

export function DestinationGrnDropdown({
  term,
  query,
  matches,
  highlightIdx,
  targetGrnId,
  onSelect,
}: DestinationGrnDropdownProps) {
  return (
    <div id="destination-grn-listbox" className={styles.comboboxDropdown} role="listbox">
      {!term ? (
        <div className={styles.emptyState}>
          Type a GRN number (e.g. 37) or customer name to search...
        </div>
      ) : matches.length > 0 ? (
        <>
          <div className={styles.dropdownHeader}>
            <span>Showing {matches.length} matching GRN{matches.length > 1 ? 's' : ''}</span>
          </div>
          {matches.map((g, idx) => (
            <div
              key={g.id}
              role="option"
              aria-selected={g.id === targetGrnId}
              className={`${styles.comboboxOption} ${
                highlightIdx === idx ? styles.comboboxOptionActive : ''
              } ${g.id === targetGrnId ? styles.comboboxOptionSelected : ''}`}
              onMouseDown={() => onSelect(g.id)}
            >
              <div className={styles.optionMain}>
                <div className={styles.optionHeaderRow}>
                  <span className={styles.optionGrnNumber}>{g.grnNumber}</span>
                  <Badge variant="neutral">{formatGrnSeasonLabel(g.date)}</Badge>
                  <span className={styles.optionCustomer}>{g.customerName}</span>
                </div>
                <div className={styles.optionDetails}>
                  <span>{g.commodityName} (Ch. {g.chamber})</span>
                </div>
              </div>
              <div className={styles.optionStock}>
                <Badge variant="primary">{g.closingBags ?? g.bags} Bags</Badge>
              </div>
            </div>
          ))}
        </>
      ) : (
        <div className={styles.emptyState}>
          No destination GRNs found matching &ldquo;{query}&rdquo;
        </div>
      )}
    </div>
  );
}
