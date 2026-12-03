'use client';

import React, { useEffect, useState } from 'react';
import type { Facility, RoleDefinition, UserSummary } from '@cold-storage/contracts';
import { Modal, Select } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { toUserEditDraft, type UserEditDraft } from '../hooks/useUserLifecycle';
import {
  applyRoleSelection,
  reconcileDraftRole,
  toggleDraftFacility,
  validateUserEditDraft,
} from '../hooks/userEditPayload.helper';
import { FacilityFieldset, FieldError, UserModalFooter, UserTextField } from './UserFormFields';
import styles from '../page.module.css';

interface EditUserModalProps {
  user: UserSummary;
  availableFacilities: Facility[];
  availableRoles: RoleDefinition[];
  saving: boolean;
  error: string | null;
  onSubmit: (userId: string, draft: UserEditDraft) => Promise<boolean>;
  onClose: () => void;
}

export function EditUserModal({
  user,
  availableFacilities,
  availableRoles,
  saving,
  error,
  onSubmit,
  onClose,
}: EditUserModalProps) {
  const [draft, setDraft] = useState<UserEditDraft>(() =>
    reconcileDraftRole(toUserEditDraft(user), availableRoles),
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Roles load asynchronously after the modal mounts; reconcile the stored
  // roleId/key once the catalog arrives without clobbering user edits.
  useEffect(() => {
    setDraft((prev) => reconcileDraftRole(prev, availableRoles));
  }, [availableRoles]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const errors = validateUserEditDraft(draft);
    setFieldErrors(errors);
    const firstError = Object.values(errors)[0];
    if (firstError) return setLocalError(firstError);

    const succeeded = await onSubmit(user.id, draft);
    if (succeeded) onClose();
  };

  const shownError = localError ?? error;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Edit Account — ${user.fullName}`}
      size="md"
      footer={
        <UserModalFooter
          submitId="submit-user-edit-btn"
          formId="edit-user-form"
          submitLabel="Save Changes"
          saving={saving}
          onCancel={onClose}
        />
      }
    >
      <form id="edit-user-form" onSubmit={handleSubmit}>
        {shownError && <Banner message={shownError} id="edit-user-error" />}

        <div className={styles.formGrid}>
          <UserTextField
            id="edit-user-fullname"
            label="Full Name *"
            value={draft.fullName}
            onChange={(fullName) => setDraft({ ...draft, fullName })}
            error={fieldErrors.fullName}
          />

          <div className={styles.formGroup}>
            <label htmlFor="edit-user-role">Role *</label>
            <Select
              id="edit-user-role"
              className={styles.formInput}
              value={draft.roleId ?? ''}
              onChange={(e) => setDraft((prev) => applyRoleSelection(prev, e.target.value, availableRoles))}
            >
              {availableRoles.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.displayName} ({opt.key})
                </option>
              ))}
            </Select>
            <FieldError id="edit-user-role-error" message={fieldErrors.role} />
          </div>

          <UserTextField
            id="edit-user-mobile"
            label="Mobile (10 Digits) *"
            type="tel"
            maxLength={10}
            value={draft.mobile}
            onChange={(mobile) => setDraft({ ...draft, mobile })}
            error={fieldErrors.mobile}
          />

          <UserTextField
            id="edit-user-email"
            label="Email Address *"
            type="email"
            value={draft.email}
            onChange={(email) => setDraft({ ...draft, email })}
            error={fieldErrors.email}
          />

          <FacilityFieldset
            facilities={availableFacilities}
            selectedIds={draft.facilityIds}
            error={fieldErrors.facilities}
            onToggle={(facilityId) =>
              setDraft((prev) => ({
                ...prev,
                facilityIds: toggleDraftFacility(prev.facilityIds, facilityId),
              }))
            }
          />
        </div>
      </form>
    </Modal>
  );
}
