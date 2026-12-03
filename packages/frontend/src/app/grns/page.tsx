'use client';

import React from 'react';
import { Banner } from '@/components/ui/Banner';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { EMPTY_MESSAGES } from '@/components/ui/stateCopy';
import { GrnListSection } from './components/GrnListSection';
import { GrnPageHeader } from './components/GrnPageHeader';
import { GrnPageModals } from './components/GrnPageModals';
import { useGrnPageController } from './hooks/useGrnPageController';
import styles from './page.module.css';

export default function GrnsPage() {
  const {
    selectedFacilityId,
    grnData,
    printError,
    printingId,
    canCreate,
    canPrint,
    canCorrect,
    canCreateChallan,
    onNavigateMerge,
    onOpenCreate,
    onSelectGrn,
    onCorrectGrn,
    onCreateChallan,
    onInternalMove,
    onSortGrn,
    onPrint,
    modalsProps,
  } = useGrnPageController();

  return (
    <div className={styles.page}>
      <GrnPageHeader
        selectedFacilityId={selectedFacilityId}
        canCorrect={canCorrect}
        canCreate={canCreate}
        onNavigateMerge={onNavigateMerge}
        onOpenCreate={onOpenCreate}
      />

      {printError && <Banner message={printError} />}

      {!selectedFacilityId ? (
        <FeedbackStates.Empty message={EMPTY_MESSAGES.noFacilityGrns} />
      ) : (
        <GrnListSection
          grnData={grnData}
          canCreate={canCreate}
          canPrint={canPrint}
          canCorrect={canCorrect}
          canCreateChallan={canCreateChallan}
          printingId={printingId}
          onOpenCreate={onOpenCreate}
          onSelectGrn={onSelectGrn}
          onCorrectGrn={onCorrectGrn}
          onCreateChallan={onCreateChallan}
          onInternalMove={onInternalMove}
          onSortGrn={onSortGrn}
          onPrint={onPrint}
        />
      )}

      <GrnPageModals {...modalsProps} />
    </div>
  );
}
