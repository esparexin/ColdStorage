'use client';

import React, { useState, useEffect } from 'react';
import { Edit2 } from 'lucide-react';
import { type Grn, type InternalMovementRecord, hybridSubscriptions, hasHybridAgreement } from '@cold-storage/contracts';
import { Badge, Button, Modal } from '@/components/ui';
import { requestApiJson } from '@/lib/api-response';
import { GrnDetailAttributesGrid } from './GrnDetailAttributesGrid';
import { GrnDetailModalFooter } from './GrnDetailModalFooter';
import { GrnMergedDetailsTable } from './GrnMergedDetailsTable';
import { GrnOutwardDetailsTable } from './GrnOutwardDetailsTable';
import styles from '../page.module.css';

interface GrnDetailModalProps {
  grn: Grn;
  allGrns?: Grn[];
  onClose: () => void;
  canPrint: boolean;
  onRenewed?: (grn: Grn) => void;
  canCorrect?: boolean;
  canCreateChallan?: boolean;
  canInternalMove?: boolean;
  printingId: string | null;
  onPrint: (type: 'grn' | 'receipt', grnId: string) => void;
  onManageLoan?: (grn: Grn) => void;
  onCorrect?: (grn: Grn) => void;
  onCreateChallan?: (grn: Grn) => void;
  onInternalMove?: (grn: Grn) => void;
  onSortGrn?: (grn: Grn) => void;
}

export function GrnDetailModal({
  grn, onRenewed, allGrns = [], onClose, canPrint,
  canCorrect = false,
  canCreateChallan = false,
  canInternalMove = false,
  printingId,
  onPrint,
  onManageLoan,
  onCorrect,
  onCreateChallan,
  onInternalMove,
  onSortGrn,
}: GrnDetailModalProps) {
  const [movements, setMovements] = useState<InternalMovementRecord[] | null>(null);

  useEffect(() => {
    let active = true;
    if (!grn.facilityId || !grn.id) return;

    requestApiJson<{ movements?: InternalMovementRecord[] }>(
      `/api/facilities/${encodeURIComponent(grn.facilityId)}/internal-movements/grn/${encodeURIComponent(grn.id)}`,
    )
      .then((data) => {
        if (active && Array.isArray(data.movements)) {
          setMovements(data.movements);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [grn.facilityId, grn.id]);

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <span>Acknowledgement Details: {grn.grnNumber}</span>
          <Badge variant={grn.status === 'OPEN' ? 'success' : 'danger'}>
            {grn.status}
          </Badge>
        </span>
      }
      headerActions={
        canCorrect && onCorrect && grn.status !== 'CLOSED' ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onCorrect(grn)}
            aria-label="Edit GRN details"
            title={
              (grn.netDeliveredBags ?? 0) > 0
                ? 'Stock has moved — only chamber may be corrected once delivery has occurred'
                : 'Edit / Correct GRN details'
            }
            leftIcon={<Edit2 size={16} aria-hidden="true" />}
          />
        ) : null
      }
      size="xl"
      footer={
        <GrnDetailModalFooter
          grn={grn}
          onClose={onClose}
          canPrint={canPrint}
          canCreateChallan={canCreateChallan}
          canInternalMove={canInternalMove}
          printingId={printingId}
          onPrint={onPrint}
          onCreateChallan={onCreateChallan}
          onInternalMove={onInternalMove}
          onSortGrn={canCorrect ? onSortGrn : undefined}
          onManageLoan={onManageLoan}
        />
      }
    >
      <div className={styles.modalBody}>
        {onRenewed && grn.status === 'OPEN' && hasHybridAgreement(grn) &&
          <HybridRenewalForm key={grn.id} grn={grn} onRenewed={onRenewed} />}
        <GrnDetailAttributesGrid grn={grn} allGrns={allGrns} movements={movements} />
        <GrnMergedDetailsTable currentGrn={grn} allGrns={allGrns} movements={movements} />
        <GrnOutwardDetailsTable currentGrn={grn} />
      </div>
    </Modal>
  );
}

function HybridRenewalForm({ grn, onRenewed }: { grn: Grn; onRenewed: (grn: Grn) => void }) {
  const [rate, setRate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  let start: string | undefined;
  try { start = hybridSubscriptions(grn, new Date()).pendingStart; }
  catch (err) { return <p role="alert">{err instanceof Error ? err.message : 'Invalid agreement'}</p>; }
  if (!start) return null;
  return <form className={styles.formGrid} onSubmit={async e => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const result = await requestApiJson<{ grn: Grn }>(
        `/api/facilities/${encodeURIComponent(grn.facilityId)}/grns/${encodeURIComponent(grn.id)}/hybrid-renewals`,
        { method: 'POST', jsonBody: { start, rate: Number(rate) } });
      setRate(''); setError(''); onRenewed(result.grn);
    } catch (err) { setError(err instanceof Error ? err.message : 'Hybrid renewal failed'); }
    finally { setSaving(false); }
  }}>
    <label className={styles.fieldGroup}>Hybrid Rate · {start} (₹/bag)
      <input type="number" min="0.01" step="0.01" required className={styles.fieldInput}
        value={rate} onChange={e => setRate(e.target.value)} disabled={saving} />
    </label>
    <Button type="submit" disabled={saving || !rate}>Confirm Renewal</Button>
    {error && <span role="alert">{error}</span>}
  </form>;
}
