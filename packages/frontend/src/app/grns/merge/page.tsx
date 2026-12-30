'use client';

import React, { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { ArrowLeft } from 'lucide-react';
import { Banner, Button, FeedbackStates } from '@/components/ui';
import { ACCESS_MESSAGES, EMPTY_MESSAGES, ERROR_TITLES, LOADING_LABELS } from '@/components/ui/stateCopy';
import { InternalMovementMergeTab } from '../components/InternalMovementMergeTab';
import { useGrnMergePage } from './useGrnMergePage';
import styles from './page.module.css';

const MergeSuccessCard = dynamic(() => import('./MergeSuccessCard').then((m) => m.MergeSuccessCard), { ssr: false });

function MergeScreenContent() {
  const {
    router, selectedFacilityId, canMerge, grns, commodities,
    loading, submitting, error, mergedTarget, mergedMovement, mergedPayment, mergedPayments, mergedTargetSummary,
    sourceIdParam, initialTargetGrn, currentFacilityName,
    handleExecuteMerge, resetMerge,
  } = useGrnMergePage();

  if (!canMerge) {
    return (
      <div className={styles.page}>
        <FeedbackStates.Error title={ERROR_TITLES.accessRestricted} message={ACCESS_MESSAGES.grnStock} />
      </div>
    );
  }

  if (!selectedFacilityId) {
    return (
      <div className={styles.page}>
        <FeedbackStates.Empty message={EMPTY_MESSAGES.noFacilityGrns} />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div className={styles.titleArea}>
          <h1 className={styles.pageTitle}>Merge into Existing GRN</h1>
          <span className={styles.pageSubtitle}>
            Consolidate multiple open source lots into a surviving target GRN ({currentFacilityName})
          </span>
        </div>
        <div className={styles.headerActions}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push('/grns')}
            leftIcon={<ArrowLeft size={14} aria-hidden="true" />}
          >
            Back to Inward of Goods
          </Button>
        </div>
      </div>

      {error && <Banner message={error} />}

      {loading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.grns} />
      ) : mergedTarget ? (
        <MergeSuccessCard
          mergedTarget={mergedTarget} mergedMovement={mergedMovement} mergedPayment={mergedPayment}
          mergedPayments={mergedPayments} mergedTargetSummary={mergedTargetSummary} facilityId={selectedFacilityId}
          onViewInward={() => router.push(`/grns?selectedGrnId=${encodeURIComponent(mergedTarget.id)}`)}
          onReset={resetMerge}
        />
      ) : grns.length < 2 || !initialTargetGrn ? (
        <FeedbackStates.Empty
          message="At least two open Inward of Goods (GRNs) in this facility are required to perform a merge."
          action={{ label: 'Back to Inward of Goods', onClick: () => router.push('/grns') }}
        />
      ) : (
        <div className={styles.mergeContainer}>
          <InternalMovementMergeTab
            currentGrn={initialTargetGrn}
            facilityId={selectedFacilityId}
            allGrns={grns}
            commodities={commodities}
            submitting={submitting}
            initiatingGrnId={sourceIdParam ?? undefined}
            onExecuteMerge={handleExecuteMerge}
          />
        </div>
      )}
    </div>
  );
}

export default function GrnMergePage() {
  return (
    <Suspense fallback={<FeedbackStates.Loading label={LOADING_LABELS.grns} />}>
      <MergeScreenContent />
    </Suspense>
  );
}
