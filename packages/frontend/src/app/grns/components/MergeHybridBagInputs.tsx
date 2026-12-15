'use client';

import React from 'react';
import { Input } from '@/components/ui';
import styles from './MergeBagTypeFields.module.css';

interface MergeHybridBagInputsProps {
  idPrefix: string;
  totalMovedBags: number;
  isDisabled: boolean;
}

export function MergeHybridBagInputs({
  idPrefix,
  totalMovedBags,
  isDisabled,
}: MergeHybridBagInputsProps) {
  return (
    <>
      <Input
        id={`${idPrefix}-hybrid-quantity-bags`}
        label="Hybrid Bags"
        rightAction={<span className={styles.rateText}>Total: {totalMovedBags}</span>}
        type="number"
        value={totalMovedBags}
        readOnly
        aria-label="Hybrid Bags (read-only)"
        disabled={isDisabled}
      />

    </>
  );
}
