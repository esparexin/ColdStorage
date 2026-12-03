import {
  indianMobileSchema,
  SYSTEM_ROLE_KEYS,
  type Role,
  type RoleDefinition,
  type UpdateUser,
  type UserSummary,
} from '@cold-storage/contracts';

export interface UserEditDraft {
  fullName: string;
  mobile: string;
  email: string;
  role: Role;
  roleId?: string;
  facilityIds: string[];
}

export function toUserEditDraft(user: UserSummary): UserEditDraft {
  return {
    fullName: user.fullName,
    mobile: user.mobile,
    email: user.email,
    role: user.role,
    roleId: user.roleId,
    facilityIds: [...user.facilityIds],
  };
}

export function resolveUserSystemRole(
  key: string | undefined,
  fallback: Role = 'OPERATOR',
): Role {
  if (key && (SYSTEM_ROLE_KEYS as readonly string[]).includes(key)) {
    return key as Role;
  }
  return fallback;
}

export function buildUserEditPatch(draft: UserEditDraft): Partial<UpdateUser> {
  const isSystemRole = (SYSTEM_ROLE_KEYS as readonly string[]).includes(draft.role);
  return {
    fullName: draft.fullName.trim(),
    mobile: draft.mobile.trim(),
    email: draft.email.trim(),
    ...(isSystemRole ? { role: draft.role } : {}),
    ...(draft.roleId ? { roleId: draft.roleId } : {}),
    facilityIds: draft.facilityIds,
  };
}

export function reconcileDraftRole(
  draft: UserEditDraft,
  availableRoles: RoleDefinition[],
): UserEditDraft {
  const matched =
    availableRoles.find((r) => r.id === draft.roleId) ??
    availableRoles.find((r) => r.key === draft.role);
  if (!matched) return draft;
  const nextRole = resolveUserSystemRole(matched.key, draft.role);
  if (matched.id === draft.roleId && nextRole === draft.role) return draft;
  return {
    ...draft,
    roleId: matched.id,
    role: nextRole,
  };
}

export function toggleDraftFacility(facilityIds: string[], facilityId: string): string[] {
  return facilityIds.includes(facilityId)
    ? facilityIds.filter((id) => id !== facilityId)
    : [...facilityIds, facilityId];
}

export function validateUserEditDraft(draft: UserEditDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.fullName.trim()) errors.fullName = 'Full name is required.';
  if (!indianMobileSchema.safeParse(draft.mobile.trim()).success) {
    errors.mobile = 'Mobile must be a valid 10-digit Indian number starting with 6-9.';
  }
  if (!draft.email.trim() || !draft.email.includes('@')) {
    errors.email = 'A valid email address is required.';
  }
  if (!draft.roleId && !draft.role) errors.role = 'A role must be selected.';
  if (draft.facilityIds.length === 0) {
    errors.facilities = 'User must be assigned to at least one facility.';
  }
  return errors;
}

export function resolveUserRoleLabel(
  user: UserSummary,
  roleDisplayById?: Map<string, string>,
): string {
  if (user.roleId && roleDisplayById?.get(user.roleId)) {
    return roleDisplayById.get(user.roleId) as string;
  }
  return user.role;
}

export function getUserRoleBadgeVariant(role: Role): 'primary' | 'warning' | 'neutral' {
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') return 'primary';
  if (role === 'OPERATOR') return 'warning';
  return 'neutral';
}

export function applyRoleSelection(
  draft: UserEditDraft,
  roleId: string,
  availableRoles: RoleDefinition[],
): UserEditDraft {
  const selected = availableRoles.find((r) => r.id === roleId);
  if (!selected) return draft;
  return {
    ...draft,
    roleId: selected.id,
    role: resolveUserSystemRole(selected.key, draft.role),
  };
}

