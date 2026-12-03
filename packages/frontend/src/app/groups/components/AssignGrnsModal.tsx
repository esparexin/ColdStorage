'use client';

import React from 'react';
import type { Group } from '@cold-storage/contracts';
import { Banner, Button, FeedbackStates, Input, Modal } from '@/components/ui';
import { useAssignGrns } from '../hooks/useAssignGrns';
import styles from '../page.module.css';

interface AssignGrnsModalProps {
  selectedFacilityId: string;
  group: Group;
  onClose: () => void;
  onSuccess: () => void;
}

export function AssignGrnsModal({
  selectedFacilityId,
  group,
  onClose,
  onSuccess,
}: AssignGrnsModalProps) {
  const {
    selectedGrnIds,
    search,
    setSearch,
    loading,
    submitting,
    error,
    toggleSelect,
    filteredGrns,
    handleSubmit,
  } = useAssignGrns(selectedFacilityId, group.id, onSuccess);

  return (
    <Modal isOpen onClose={onClose} title={`Assign GRNs to ${group.name}`} size="lg">
      <form onSubmit={handleSubmit} className={styles.modalForm}>
        {error && <Banner message={error} />}

        <Input
          id="assign-search-grns"
          label="Search Unassigned GRNs"
          type="text"
          placeholder="Search by GRN #, commodity, chamber…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {loading ? (
          <FeedbackStates.Loading label="Loading unassigned GRNs…" />
        ) : filteredGrns.length === 0 ? (
          <FeedbackStates.Empty message="No unassigned GRNs available for assignment." />
        ) : (
          <div className={styles.grnPickerList} role="listbox" aria-label="Select GRNs to assign">
            {filteredGrns.map((grn) => {
              const isSelected = selectedGrnIds.has(grn.id);
              return (
                <div
                  key={grn.id}
                  role="option"
                  aria-selected={isSelected}
                  className={`${styles.grnPickerItem} ${isSelected ? styles.grnPickerItemActive : ''}`}
                  onClick={() => toggleSelect(grn.id)}
                >
                  <div>
                    <strong>GRN #{grn.grnNumber}</strong> — {grn.commodityName} ({grn.bags} bags, Chamber {grn.chamber})
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                      Trader: {grn.customerName} | Receipt #{grn.inwardReceiptNumber} | Status: {grn.status}
                    </div>
                  </div>
                  <div>
                    <label onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(grn.id)}
                        aria-label={`Select GRN ${grn.grnNumber}`}
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className={styles.modalFooter}>
          <span style={{ fontSize: 'var(--text-sm)', marginRight: 'auto', color: 'var(--color-text-secondary)' }}>
            {selectedGrnIds.size} {selectedGrnIds.size === 1 ? 'GRN' : 'GRNs'} selected
          </span>
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            id="submit-assign-grns-btn"
            type="submit"
            variant="primary"
            isLoading={submitting}
            disabled={selectedGrnIds.size === 0}
          >
            Assign Selected
          </Button>
        </div>
      </form>
    </Modal>
  );
}
