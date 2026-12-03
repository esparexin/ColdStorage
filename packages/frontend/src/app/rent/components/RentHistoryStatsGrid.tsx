'use client';

import React from 'react';
import { StatCard, StatGrid } from '@/components/ui';
import styles from '../page.module.css';

interface RentHistoryStatsGridProps {
  grnNumber: string;
  statRentLabel: string;
  statTotalRent: string;
  statPaid: string;
  statRemaining: string;
}

export function RentHistoryStatsGrid({
  grnNumber,
  statRentLabel,
  statTotalRent,
  statPaid,
  statRemaining,
}: RentHistoryStatsGridProps) {
  return (
    <div className={styles.compactStats}>
      <StatGrid label={`Rent summary for ${grnNumber}`}>
        <StatCard label={statRentLabel} value={statTotalRent} />
        <StatCard label="Total Paid" value={statPaid} accent="success" />
        <StatCard
          label="Remaining Due"
          value={statRemaining}
          accent={statRemaining.includes('Settled') ? 'success' : 'warning'}
        />
      </StatGrid>
    </div>
  );
}
