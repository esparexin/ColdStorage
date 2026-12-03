'use client';

import React from 'react';
import type { Facility, RoleDefinition } from '@cold-storage/contracts';
import { Modal, Select } from '@/components/ui';
import { Banner } from '@/components/ui/Banner';
import { useProvisionUserForm } from '../hooks/useProvisionUserForm';
import { FacilityFieldset, FieldError, UserModalFooter, UserTextField } from './UserFormFields';
import styles from '../page.module.css';

interface ProvisionUserModalProps {
  availableFacilities: Facility[];
  availableRoles: RoleDefinition[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function ProvisionUserModal({
  availableFacilities,
  availableRoles,
  onClose,
  onSuccess,
}: ProvisionUserModalProps) {
  const form = useProvisionUserForm({
    availableFacilities,
    availableRoles,
    onClose,
    onSuccess,
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Provision New User Account"
      size="md"
      footer={
        <UserModalFooter
          submitId="submit-user-btn"
          formId="provision-user-form"
          submitLabel="Create Account"
          saving={form.creating}
          onCancel={onClose}
        />
      }
    >
      <form id="provision-user-form" onSubmit={form.handleCreateUser}>
        {form.createError && <Banner message={form.createError} id="provision-error" />}

        <div className={styles.formGrid}>
          <UserTextField
            id="user-fullname"
            label="Full Name *"
            placeholder="e.g. Ramesh Kumar"
            value={form.fullName}
            onChange={form.setFullName}
            error={form.fieldErrors.fullName}
          />

          <UserTextField
            id="user-username"
            label="Username *"
            placeholder="e.g. ramesh.k"
            value={form.username}
            onChange={form.setUsername}
            error={form.fieldErrors.username}
          />

          <UserTextField
            id="user-empid"
            label="Employee ID *"
            placeholder="e.g. EMP-1042"
            value={form.employeeId}
            onChange={form.setEmployeeId}
            error={form.fieldErrors.employeeId}
          />

          <div className={styles.formGroup}>
            <Select
              id="user-role"
              label="Role"
              required
              value={form.roleId}
              onChange={(e) => form.setRoleId(e.target.value)}
            >
              {availableRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.displayName} ({r.key})
                </option>
              ))}
            </Select>
            <FieldError id="user-role-error" message={form.fieldErrors.role} />
            {form.selectedRole && (
              <p className={styles.unauthorizedHint} aria-live="polite">
                {form.selectedRole.permissions.length} permissions
                {form.selectedRole.hasGlobalFacilityScope ? ' · all facilities' : ''} —{' '}
                {form.selectedRole.description || form.selectedRole.key}
              </p>
            )}
          </div>

          <UserTextField
            id="user-mobile"
            label="Mobile (10 Digits) *"
            type="tel"
            placeholder="e.g. 9876543210"
            maxLength={10}
            value={form.mobile}
            onChange={form.setMobile}
            error={form.fieldErrors.mobile}
          />

          <UserTextField
            id="user-email"
            label="Email Address *"
            type="email"
            placeholder="e.g. ramesh@coldstorage.com"
            value={form.email}
            onChange={form.setEmail}
            error={form.fieldErrors.email}
          />

          <UserTextField
            id="user-temp-password"
            label="Initial Temporary Password *"
            type="password"
            placeholder="Minimum 8 characters (forced reset on first login)"
            fullWidth
            value={form.temporaryPassword}
            onChange={form.setTemporaryPassword}
            error={form.fieldErrors.temporaryPassword}
          />

          <FacilityFieldset
            facilities={availableFacilities}
            selectedIds={form.selectedFacilityIds}
            error={form.fieldErrors.facilities}
            onToggle={form.handleFacilityToggle}
          />
        </div>
      </form>
    </Modal>
  );
}
