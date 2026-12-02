import type { Request } from 'express';
import {
  hasGlobalFacilityScope,
  permissionsForRole,
  roleSchema,
  type PermissionKey,
  type Role,
} from '@cold-storage/contracts';
import type { GateState } from '../../middleware/auth.middleware.js';
import { roleService } from '../roles/role.service.js';
import { userRepository } from './user.repository.js';

export interface ActorAuthority {
  userId: string;
  facilityIds: string[];
  permissions: readonly string[];
  hasGlobalScope: boolean;
}

/** Resolves DB-authoritative actor permissions and facility scope for user-admin guards. */
export async function resolveActorAuthority(req: Request): Promise<ActorAuthority> {
  const actorUserId = req.user!.userId;
  const gate: GateState | undefined = req.gateState;
  if (gate) {
    return {
      userId: actorUserId,
      facilityIds: gate.facilityIds,
      permissions: gate.permissions,
      hasGlobalScope: gate.hasGlobalScope,
    };
  }
  const actorUser = await userRepository.findById(actorUserId);
  if (!actorUser) {
    throw new Error('Unauthorized: Acting user not found');
  }
  const resolved = await roleService.resolvePermissionsForUser(actorUser);
  return {
    userId: actorUserId,
    facilityIds: actorUser.facilityIds,
    permissions: resolved.permissions,
    hasGlobalScope: resolved.hasGlobalScope,
  };
}

/** Prevents privilege escalation: actor cannot assign permissions or global scope they lack. */
export async function assertRoleAssignable(
  actor: ActorAuthority,
  roleId?: string,
  role?: string,
): Promise<void> {
  if (!roleId && !role) return;
  const target = roleId
    ? await roleService.getRole(roleId)
    : await roleService.getRole(role as string);
  let targetPermissions: readonly PermissionKey[];
  let targetHasGlobalScope: boolean;
  if (target) {
    targetPermissions = target.permissions;
    targetHasGlobalScope = target.hasGlobalFacilityScope;
  } else {
    const parsed = roleSchema.safeParse(role);
    if (!roleId && parsed.success) {
      targetPermissions = permissionsForRole(parsed.data);
      targetHasGlobalScope = hasGlobalFacilityScope(parsed.data);
    } else {
      throw new Error(`Role '${roleId ?? role}' not found`);
    }
  }
  if (targetHasGlobalScope && !actor.hasGlobalScope) {
    throw new Error('Unauthorized: Cannot grant global facility scope without holding it');
  }
  const actorPerms = new Set<string>(actor.permissions);
  const unheld = targetPermissions.filter((perm) => !actorPerms.has(perm));
  if (unheld.length > 0) {
    throw new Error(`Unauthorized: Cannot assign permissions you do not hold: ${unheld.join(', ')}`);
  }
}

/** Prevents horizontal facility pivot: non-global actors can only assign facilities they hold. */
export function assertFacilityIdsAssignable(actor: ActorAuthority, facilityIds?: string[]): void {
  if (!facilityIds || actor.hasGlobalScope) return;
  if (facilityIds.length === 0) {
    throw new Error('Unauthorized: Cannot assign unassigned facilities');
  }
  const outside = facilityIds.filter((fid) => !actor.facilityIds.includes(fid));
  if (outside.length > 0) {
    throw new Error(`Unauthorized: Cannot assign unassigned facilities: ${outside.join(', ')}`);
  }
}

/**
 * Enforces object-level bounds on target user mutations (updates and password resets).
 * Requires strict facility-set containment (not mere overlap) and target-permission subset.
 */
export async function assertTargetUserManageable(
  actor: ActorAuthority,
  targetUserId: string,
): Promise<void> {
  if (actor.hasGlobalScope) return;
  const existing = await userRepository.findById(targetUserId);
  if (!existing) return;

  const targetResolved = await roleService.resolvePermissionsForUser(existing);
  if (targetResolved.hasGlobalScope || existing.facilityIds.length === 0) {
    throw new Error('Unauthorized: Cannot manage user outside assigned facility scope');
  }
  const allFacilitiesAuthorized = existing.facilityIds.every((fid) =>
    actor.facilityIds.includes(fid),
  );
  if (!allFacilitiesAuthorized) {
    throw new Error('Unauthorized: Cannot manage user outside assigned facility scope');
  }
  const actorPerms = new Set<string>(actor.permissions);
  const unheld = targetResolved.permissions.filter((perm) => !actorPerms.has(perm));
  if (unheld.length > 0) {
    throw new Error('Unauthorized: Cannot manage user holding permissions you do not hold');
  }
}

/**
 * Builds a MongoDB query filter scoping `GET /api/users` to accounts whose entire
 * facility set is within the actor's facilities and whose permissions are a subset of actor's.
 * Returns `null` when the actor can see zero users.
 */
export async function resolveListableUserFilter(
  actor: ActorAuthority,
): Promise<Record<string, unknown> | null> {
  if (actor.hasGlobalScope) return {};
  if (actor.facilityIds.length === 0) return null;

  const actorPerms = new Set<string>(actor.permissions);
  const roles = await roleService.listRoles();
  const allowedRoleIds = roles
    .filter((r) => !r.hasGlobalFacilityScope && r.permissions.every((p) => actorPerms.has(p)))
    .map((r) => r.id);

  const nonGlobalLegacy: Role[] = ['ADMIN', 'OPERATOR', 'READ_ONLY'];
  const allowedLegacyRoles = nonGlobalLegacy.filter((r) =>
    permissionsForRole(r).every((p) => actorPerms.has(p)),
  );
  const seededIds = new Set(roles.map((r) => r.id));
  const unseededSystemRoleIds = allowedLegacyRoles
    .map((r) => `rol-system-${r.toLowerCase().replace(/_/g, '-')}`)
    .filter((id) => !seededIds.has(id));

  const roleIdWhitelist = [...allowedRoleIds, ...unseededSystemRoleIds];
  const roleClauses: Array<Record<string, unknown>> = [];
  if (roleIdWhitelist.length > 0) {
    roleClauses.push({ roleId: { $in: roleIdWhitelist } });
  }
  if (allowedLegacyRoles.length > 0) {
    roleClauses.push({
      $or: [{ roleId: null }, { roleId: { $exists: false } }],
      role: { $in: allowedLegacyRoles },
    });
  }
  if (roleClauses.length === 0) return null;

  return {
    $and: [
      { facilityIds: { $ne: [], $not: { $elemMatch: { $nin: actor.facilityIds } } } },
      { $or: roleClauses },
    ],
  };
}
