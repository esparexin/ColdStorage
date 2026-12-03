'use client';

import React from 'react';
import { GitMerge, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import styles from '../page.module.css';

interface GrnPageHeaderProps {
  selectedFacilityId: string | null;
  canCorrect: boolean;
  canCreate: boolean;
  onNavigateMerge: () => void;
  onOpenCreate: () => void;
}

export function GrnPageHeader({
  selectedFacilityId,
  canCorrect,
  canCreate,
  onNavigateMerge,
  onOpenCreate,
}: GrnPageHeaderProps) {
  return (
    <div className={styles.headerRow}>
      <div className={styles.titleArea}>
        <h1 className={styles.pageTitle}>Inward of Goods</h1>
      </div>

      <div className={styles.headerActions}>
        {canCorrect && selectedFacilityId && (
          <Button
            id="merge-grns-header-btn"
            variant="outline"
            onClick={onNavigateMerge}
            leftIcon={<GitMerge size={16} aria-hidden="true" />}
          >
            Merge GRNs
          </Button>
        )}
        {canCreate && selectedFacilityId && (
          <Button
            id="create-grn-header-btn"
            variant="primary"
            onClick={onOpenCreate}
            leftIcon={<Plus size={16} aria-hidden="true" />}
          >
            Create Inward of Goods
          </Button>
        )}
      </div>
    </div>
  );
}
