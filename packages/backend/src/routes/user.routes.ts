import type { Request, Response } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import {
  createUserSchema,
  paginationSchema,
  resetUserPasswordSchema,
  updateUserSchema,
} from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import {
  assertFacilityIdsAssignable,
  assertRoleAssignable,
  assertTargetUserManageable,
  resolveActorAuthority,
  resolveListableUserFilter,
} from '../modules/users/user-access.guard.js';
import { userService } from '../modules/users/user.service.js';
import { getParamId } from '../utils/params.js';
import { classifyDomainError, sendInternalError } from '../utils/http-error.js';

export const userRouter = asyncRouter();

// All user management routes require authentication, forced-password-change completion, and 'user:manage' permission
userRouter.use(authenticate);
userRouter.use(requirePasswordChanged);
userRouter.use(requirePermission('user:manage'));

function sendUserMutationError(res: Response, err: unknown, fallbackMessage: string): void {
  const message = err instanceof Error ? err.message : fallbackMessage;
  const status = classifyDomainError(message) === 'unauthorized' ? 403 : 400;
  res.status(status).json({ error: message });
}

userRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  const parseResult = createUserSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }

  try {
    const actor = await resolveActorAuthority(req);
    await assertRoleAssignable(actor, parseResult.data.roleId, parseResult.data.role);
    assertFacilityIdsAssignable(actor, parseResult.data.facilityIds);
    const user = await userService.createUser(parseResult.data, req.user!.userId);
    res.status(201).json({ user });
  } catch (err: unknown) {
    sendUserMutationError(res, err, 'User creation failed');
  }
});

userRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  const query = paginationSchema.safeParse(req.query);
  const page = query.success ? query.data.page : 1;
  const limit = query.success ? query.data.limit : 20;

  try {
    const actor = await resolveActorAuthority(req);
    const filter = await resolveListableUserFilter(actor);
    if (filter === null) {
      res.status(200).json({ items: [], total: 0 });
      return;
    }
    const result = await userService.listUsers(page, limit, filter);
    res.status(200).json(result);
  } catch (err: unknown) {
    sendInternalError(res, err, 'User listing failed');
  }
});

/**
 * Partial lifecycle update (profile, role, facility scope, and status).
 * Deactivation is expressed via `status: 'DISABLED'` rather than record deletion so the
 * immutable audit trail keeps its referent; the service also revokes live sessions.
 */
userRouter.patch('/:id', async (req: Request, res: Response): Promise<void> => {
  const parseResult = updateUserSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }

  const targetId = getParamId(req.params.id);
  if (targetId === req.user?.userId && parseResult.data.status === 'DISABLED') {
    res.status(400).json({ error: 'An administrator cannot disable their own account' });
    return;
  }

  try {
    const actor = await resolveActorAuthority(req);
    await assertTargetUserManageable(actor, targetId);
    await assertRoleAssignable(actor, parseResult.data.roleId, parseResult.data.role);
    assertFacilityIdsAssignable(actor, parseResult.data.facilityIds);
    const user = await userService.updateUser(targetId, parseResult.data, req.user!.userId);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.status(200).json({ user });
  } catch (err: unknown) {
    sendUserMutationError(res, err, 'User update failed');
  }
});

/**
 * P0-Decision 8: Admin re-issues a temporary password; the user must change it on next login.
 */
userRouter.post('/:id/reset-password', async (req: Request, res: Response): Promise<void> => {
  const parseResult = resetUserPasswordSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }

  try {
    const targetId = getParamId(req.params.id);
    const actor = await resolveActorAuthority(req);
    await assertTargetUserManageable(actor, targetId);
    const user = await userService.resetUserPassword(
      targetId,
      parseResult.data,
      req.user!.userId,
    );
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.status(200).json({ user });
  } catch (err: unknown) {
    sendUserMutationError(res, err, 'Password reset failed');
  }
});