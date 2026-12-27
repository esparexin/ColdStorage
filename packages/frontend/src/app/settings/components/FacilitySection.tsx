'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { Plus } from 'lucide-react';
import type { Facility } from '@cold-storage/contracts';
import { Banner, Button, ConfirmDialog, DataTable } from '@/components/ui';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { EMPTY_MESSAGES, ERROR_TITLES, LOADING_LABELS } from '@/components/ui/stateCopy';
import { useFacilitiesData } from '../hooks/useFacilitiesData';
import { buildFacilityColumns } from './FacilityColumns';
import styles from './FacilitySection.module.css';

const FacilityFormModal = dynamic(() => import('./FacilityFormModal').then((m) => m.FacilityFormModal), { ssr: false });

/**
 * Facility is the tenancy and access-scope root. It carries no storage hierarchy: chambers are
 * free-text labels on each GRN. These records are maintained by SUPER_ADMIN only, so this
 * section is only reachable from Settings, which is already gated on `settings:manage`.
 */
export function FacilitySection() {
  const [editing, setEditing] = useState<Facility | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const {
    facilities,
    loading,
    error,
    deleting,
    setDeleting,
    actionError,
    setActionError,
    deletePending,
    togglingId,
    fetchFacilities,
    refreshFacilities,
    handleDelete,
    handleToggleActive,
  } = useFacilitiesData();

  const columns = useMemo(
    () =>
      buildFacilityColumns({
        togglingId,
        onEdit: setEditing,
        onToggleActive: (row) => void handleToggleActive(row),
        onRequestDelete: (row) => {
          setActionError(null);
          setDeleting(row);
        },
      }),
    [togglingId, handleToggleActive, setActionError, setDeleting],
  );

  return (
    <div className={styles.sectionCard}>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>Facilities</h2>
        <div style={{ marginLeft: 'auto' }}>
          <Button
            id="add-facility-btn"
            variant="outline"
            size="sm"
            onClick={() => setIsCreating(true)}
            leftIcon={<Plus size={14} aria-hidden="true" />}
          >
            Add Facility
          </Button>
        </div>
      </div>

      <p className={styles.sectionHint}>
        Chambers are recorded as free text on each inward receipt, so there is no storage layout to
        configure here.
      </p>

      {loading ? (
        <FeedbackStates.Loading label={LOADING_LABELS.facilities} />
      ) : error ? (
        <FeedbackStates.Error
          title={ERROR_TITLES.facilities}
          message={error}
          onRetry={() => void fetchFacilities()}
        />
      ) : facilities.length === 0 ? (
        <FeedbackStates.Empty message={EMPTY_MESSAGES.facilities} />
      ) : (
        <DataTable
          columns={columns}
          rows={facilities}
          rowKey={(row) => row.id}
          caption="Configured facilities"
          onRowClick={setEditing}
        />
      )}

      {actionError && <Banner message={actionError} id="facility-action-error" />}

      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete Facility"
        message={
          deleting
            ? `Delete facility "${deleting.name}" (${deleting.code})? A facility that still has inward receipts, inventory or rent payments cannot be deleted.`
            : ''
        }
        cancelLabel="Cancel"
        confirmLabel="Delete"
        isBusy={deletePending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
      />

      {(isCreating || editing) && (
        <FacilityFormModal
          facility={editing}
          onClose={() => {
            setIsCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setIsCreating(false);
            setEditing(null);
            void fetchFacilities();
            // Keep the app-wide facility selector in step so a newly created facility is
            // selectable without a full page reload.
            void refreshFacilities();
          }}
        />
      )}
    </div>
  );
}
