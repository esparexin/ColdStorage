'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { Facility, RoleDefinition, UserSummary } from '@cold-storage/contracts';
import type { UserEditDraft } from '../hooks/useUserLifecycle';

const EditUserModal = dynamic(() => import('./EditUserModal').then((m) => m.EditUserModal), { ssr: false });
const ProvisionUserModal = dynamic(() => import('./ProvisionUserModal').then((m) => m.ProvisionUserModal), { ssr: false });
const ResetPasswordModal = dynamic(() => import('./ResetPasswordModal').then((m) => m.ResetPasswordModal), { ssr: false });

interface UserLifecycleModalsProps {
  provisioningOpen: boolean;
  editingUser: UserSummary | null;
  resettingUser: UserSummary | null;
  availableFacilities: Facility[];
  availableRoles: RoleDefinition[];
  saving: boolean;
  error: string | null;
  onCloseProvisioning: () => void;
  onProvisioned: (message: string) => void;
  onCloseEdit: () => void;
  onSubmitEdit: (userId: string, draft: UserEditDraft) => Promise<boolean>;
  onCloseReset: () => void;
  onSubmitReset: (userId: string, temporaryPassword: string) => Promise<boolean>;
}

/**
 * Groups the user lifecycle dialogs so the route coordinator only decides which dialog is
 * open. Extracted from `page.tsx` to keep the page a coordinator rather than a dialog host.
 */
export function UserLifecycleModals({
  provisioningOpen,
  editingUser,
  resettingUser,
  availableFacilities,
  availableRoles,
  saving,
  error,
  onCloseProvisioning,
  onProvisioned,
  onCloseEdit,
  onSubmitEdit,
  onCloseReset,
  onSubmitReset,
}: UserLifecycleModalsProps) {
  return (
    <>
      {provisioningOpen && (
        <ProvisionUserModal
          availableFacilities={availableFacilities}
          availableRoles={availableRoles}
          onClose={onCloseProvisioning}
          onSuccess={onProvisioned}
        />
      )}

      {editingUser && (
        <EditUserModal
          user={editingUser}
          availableFacilities={availableFacilities}
          availableRoles={availableRoles}
          saving={saving}
          error={error}
          onSubmit={onSubmitEdit}
          onClose={onCloseEdit}
        />
      )}

      {resettingUser && (
        <ResetPasswordModal
          user={resettingUser}
          saving={saving}
          error={error}
          onSubmit={onSubmitReset}
          onClose={onCloseReset}
        />
      )}
    </>
  );
}