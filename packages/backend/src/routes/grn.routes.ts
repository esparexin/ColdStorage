import type { Request, Response } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import {
  correctGrnSchema, confirmHybridRateSchema,
  createGrnSchema,
  grnListResponseSchema,
  grnQuerySchema,
  updateGrnLoanStatusSchema,
} from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { requireFacilityScope } from '../middleware/facility.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import { confirmHybridRate } from '../modules/grn/handlers/confirm-hybrid-rate.handler.js';
import { grnService } from '../modules/grn/grn.service.js';
import { sendServiceError } from '../utils/http-error.js';
import { getParamId } from '../utils/params.js';
import { handleGrnCreateError } from './grn-route-errors.helper.js';

export const grnRouter = asyncRouter();
grnRouter.use(authenticate, requirePasswordChanged);

const facilityScope = requireFacilityScope((req) => getParamId(req.params.facilityId));
const childGrnScope = requireFacilityScope(async (req) =>
  grnService.resolveFacilityIdForGrn(getParamId(req.params.grnId)),
);

async function ensureGrnInFacility(facilityId: string, grnId: string, res: Response): Promise<boolean> {
  const grnFacilityId = await grnService.resolveFacilityIdForGrn(grnId);
  if (!grnFacilityId || grnFacilityId !== facilityId) {
    res.status(404).json({ error: `GRN '${grnId}' not found in facility '${facilityId}'` });
    return false;
  }
  return true;
}

grnRouter.post('/facilities/:facilityId/grns', requirePermission('grn:create'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  if (req.body && typeof req.body.facilityId === 'string' && req.body.facilityId !== facilityId) {
    res.status(400).json({
      error: `Payload facilityId '${req.body.facilityId}' does not match route facilityId '${facilityId}'`,
    });
    return;
  }
  const parseResult = createGrnSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }
  try {
    const { grn, acknowledgement } = await grnService.createGrn(facilityId, parseResult.data, req.user!.userId);
    res.status(201).json({ grn, acknowledgement });
  } catch (err: unknown) {
    handleGrnCreateError(res, err, parseResult.data.grnNumber);
  }
});

grnRouter.get('/facilities/:facilityId/grns', requirePermission('grn:view'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const parseResult = grnQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Invalid query parameters', details: parseResult.error.flatten() });
    return;
  }
  try {
    res.status(200).json(grnListResponseSchema.parse(await grnService.listGrns(facilityId, parseResult.data)));
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to list GRNs');
  }
});

grnRouter.get('/facilities/:facilityId/grns/next-grn-number', requirePermission('grn:view'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  try {
    res.status(200).json(await grnService.getGrnNumberGuidance(getParamId(req.params.facilityId)));
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to load GR number guidance');
  }
});

grnRouter.get('/grns/:grnId', requirePermission('grn:view'), childGrnScope, async (req: Request, res: Response): Promise<void> => {
  try {
    const grn = await grnService.getGrnById(getParamId(req.params.grnId));
    if (!grn) {
      res.status(404).json({ error: 'GRN not found' });
      return;
    }
    res.status(200).json({ grn });
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to get GRN');
  }
});

grnRouter.get('/grns/:grnId/acknowledgement', requirePermission('grn:view'), childGrnScope, async (req: Request, res: Response): Promise<void> => {
  try {
    const acknowledgement = await grnService.getAcknowledgementByGrnId(getParamId(req.params.grnId));
    if (!acknowledgement) {
      res.status(404).json({ error: 'GRN not found' });
      return;
    }
    res.status(200).json({ acknowledgement });
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to get GRN acknowledgement');
  }
});

grnRouter.get('/facilities/:facilityId/grns/:grnId/movement-history', requirePermission('grn:view'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const grnId = getParamId(req.params.grnId);
  if (!(await ensureGrnInFacility(facilityId, grnId, res))) return;
  try {
    const history = await grnService.getGrnMovementHistory(facilityId, grnId);
    if (!history) {
      res.status(404).json({ error: `GRN '${grnId}' movement history not found` });
      return;
    }
    res.status(200).json({ history });
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to get GRN movement history');
  }
});

grnRouter.patch('/facilities/:facilityId/grns/:grnId', requirePermission('grn:correct'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const grnId = getParamId(req.params.grnId);
  if (!(await ensureGrnInFacility(facilityId, grnId, res))) return;
  const parseResult = correctGrnSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }
  try {
    const grn = await grnService.correctGrn(facilityId, grnId, parseResult.data, req.user!.userId);
    res.status(200).json({ grn });
  } catch (err: unknown) {
    sendServiceError(res, err, 'GRN correction failed');
  }
});

grnRouter.patch('/facilities/:facilityId/grns/:grnId/loan-status', requirePermission('grn:create'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const grnId = getParamId(req.params.grnId);
  if (!(await ensureGrnInFacility(facilityId, grnId, res))) return;
  const parseResult = updateGrnLoanStatusSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }
  try {
    const grn = await grnService.updateLoanStatus(facilityId, grnId, parseResult.data, req.user!.userId);
    res.status(200).json({ grn });
  } catch (err: unknown) {
    sendServiceError(res, err, 'Updating GRN loan status failed');
  }
});

grnRouter.post('/facilities/:facilityId/grns/:grnId/hybrid-renewals', requirePermission('grn:create'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const grnId = getParamId(req.params.grnId);
  if (!(await ensureGrnInFacility(facilityId, grnId, res))) return;
  const parsed = confirmHybridRateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid Hybrid renewal date and rate' });
    return;
  }
  try {
    await confirmHybridRate(facilityId, grnId, parsed.data, req.user!.userId);
    res.status(200).json({ grn: await grnService.getGrnById(grnId) });
  } catch (err: unknown) {
    sendServiceError(res, err, 'Hybrid renewal failed');
  }
});
