import type { Request, Response } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import {
  createFacilitySchema,
  facilityQuerySchema,
  updateFacilitySchema,
} from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { requireFacilityScope } from '../middleware/facility.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import { facilityService } from '../modules/facilities/facility.service.js';
import { sendServiceError } from '../utils/http-error.js';
import { getParamId } from '../utils/params.js';

export const facilityRouter = asyncRouter();

facilityRouter.use(authenticate);
facilityRouter.use(requirePasswordChanged);

facilityRouter.post('/', requirePermission('settings:manage'), async (req: Request, res: Response): Promise<void> => {
  const parseResult = createFacilitySchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }

  try {
    const facility = await facilityService.createFacility(parseResult.data, req.user!.userId);
    res.status(201).json({ facility });
  } catch (err: unknown) {
      sendServiceError(res, err, 'Facility creation failed');
  }
});

facilityRouter.get('/', requirePermission('facility:view'), async (req: Request, res: Response): Promise<void> => {
  try {
    const query = facilityQuerySchema.safeParse(req.query);
    const includeInactive = query.success ? (query.data.includeInactive ?? false) : false;
    // Tenancy scope prefers DB-resolved gateState.hasGlobalScope with static fallback.
    const facilities = await facilityService.listFacilities(
      req.user!.facilityIds,
      req.user!.role,
      includeInactive,
      req.gateState?.hasGlobalScope,
    );
    res.status(200).json({ items: facilities, total: facilities.length });
  } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to list facilities');
  }
});

facilityRouter.patch(
  '/:facilityId',
  requirePermission('settings:manage'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    const parseResult = updateFacilitySchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
      return;
    }

    try {
      const facilityId = getParamId(req.params.facilityId);
      const updated = await facilityService.updateFacility(facilityId, parseResult.data, req.user!.userId);
      if (!updated) {
        res.status(404).json({ error: 'Facility not found' });
        return;
      }
      res.status(200).json({ facility: updated });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Facility update failed');
    }
  },
);

facilityRouter.delete(
  '/:facilityId',
  requirePermission('settings:manage'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const facilityId = getParamId(req.params.facilityId);
      const deleted = await facilityService.deleteFacility(facilityId, req.user!.userId);
      if (!deleted) {
        res.status(404).json({ error: 'Facility not found' });
        return;
      }
      res.status(200).json({ deleted: true, id: facilityId });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Facility deletion failed');
    }
  },
);
