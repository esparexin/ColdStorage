'use client';

import React, { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import type { CommodityStock } from '@cold-storage/contracts';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { EMPTY_MESSAGES } from '@/components/ui/stateCopy';
import styles from '@/app/page.module.css';

export function CommodityStockSection({
  items,
  totalOccupied,
}: {
  items: CommodityStock[];
  totalOccupied: number;
}) {
  const router = useRouter();
  const commodityColumns = useMemo<DataTableColumn<CommodityStock>[]>(
    () => [
      {
        key: 'name',
        header: 'Commodity',
        render: (row) => row.commodityName,
      },
      {
        key: 'bags',
        header: 'Bags in Storage',
        render: (row) => row.totalBags.toLocaleString('en-IN'),
        align: 'right',
      },
      {
        key: 'share',
        header: 'Share of Stock',
        render: (row) => {
          const pct =
            totalOccupied > 0 ? Math.round((row.totalBags / totalOccupied) * 100) : 0;
          return `${pct}%`;
        },
        align: 'right',
      },
    ],
    [totalOccupied],
  );

  return (
    <section className={styles.section} aria-label="Commodity stock breakdown">
      <h2 className={styles.sectionTitle}>Commodity Stock</h2>
      {items.length === 0 ? (
        <FeedbackStates.Empty message={EMPTY_MESSAGES.commodityStock} />
      ) : (
        <DataTable
          columns={commodityColumns}
          rows={items}
          rowKey={(row) => row.commodityId}
          caption="Commodity stock breakdown"
          onRowClick={() => router.push('/grn-stock')}
        />
      )}
    </section>
  );
}
