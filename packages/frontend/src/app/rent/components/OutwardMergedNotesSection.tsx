'use client';

import React from 'react';
import { Badge } from '@/components/ui';
import type { MergedGrnNote } from '../hooks/useGrnDeliveries';
import styles from './RentOutwardHistoryTab.module.css';

interface OutwardMergedNotesSectionProps {
  mergedNotes: MergedGrnNote[];
}

export function OutwardMergedNotesSection({ mergedNotes }: OutwardMergedNotesSectionProps) {
  if (mergedNotes.length === 0) return null;

  return (
    <div className={styles.mergeSection}>
      <div className={styles.sectionHeader}>
        <p className={styles.sectionLabel}>
          Internal Movements & Seasonal Continuity ({mergedNotes.length})
        </p>
      </div>
      <div className={styles.outwardList}>
        {mergedNotes.map((note) => (
          <div key={note.id} className={styles.outwardCard}>
            <div className={styles.cardLeft}>
              <div className={styles.cardHead}>
                <strong className={styles.challanRef}>{note.title}</strong>
                <Badge variant="success">Seasonal Continuity</Badge>
                <Badge variant="neutral">{note.date}</Badge>
              </div>
              <span className={styles.cardMeta}>
                <span>+{note.bags.toLocaleString('en-IN')} bags</span>
                {note.repackedDetail && <span>({note.repackedDetail})</span>}
                <span>•</span>
                <span>From: {note.source}</span>
                {note.carriedRent > 0 && (
                  <span>• Additional Rent: ₹{note.carriedRent.toLocaleString('en-IN')}</span>
                )}
                {note.separateSourceRent > 0 && (
                  <span>
                    • Source Rent: ₹{note.separateSourceRent.toLocaleString('en-IN')} (Separate
                    Pending Bills)
                  </span>
                )}
              </span>
              <span className={styles.cardNotes}>
                Reason: {note.reason} · Merged into surviving lot without carry-forward debt.
              </span>
            </div>
            <div className={styles.cardRight}>
              <strong className={styles.rentAmount}>
                {note.carriedRent > 0 ? `+₹${note.carriedRent.toLocaleString('en-IN')}` : '₹0'}
              </strong>
              <span className={styles.rentFormula}>
                {note.carriedRent > 0 ? 'Additional Rent' : 'Continuous Season (Separate Bills)'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
