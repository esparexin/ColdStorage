import type { Request, Response } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import {
  correctGrnSchema,
  createGrnSchema,
  deleteGrnInputSchema,
  grnQuerySchema,
  updateGrnLoanStatusSchema,
} from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { requireFacilityScope } from '../middleware/facility.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import { grnService } from '../modules/grn/grn.service.js';
import { sendServiceError } from '../utils/http-error.js';
import { getParamId } from '../utils/params.js';
import { handleGrnCreateError, handleGrnDeleteError } from './grn-route-errors.helper.js';

export const grnRouter = asyncRouter();

grnRouter.use(authenticate);
grnRouter.use(requirePasswordChanged);

// Create Inward Goods Receipt Note
grnRouter.post(
  '/facilities/:facilityId/grns',
  requirePermission('grn:create'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);

    // Ensure client body does not contradict the authorized route facilityId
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
  },
);

// List GRNs for facility
grnRouter.get(
  '/facilities/:facilityId/grns',
  requirePermission('grn:view'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);
    const parseResult = grnQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Invalid query parameters', details: parseResult.error.flatten() });
      return;
    }

    try {
      const result = await grnService.listGrns(facilityId, parseResult.data);
      res.status(200).json(result);
    } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to list GRNs');
    }
  },
);

// GR Number guidance for the Inward form (informational only; entry is manual and unsequenced)
grnRouter.get(
  '/facilities/:facilityId/grns/next-grn-number',
  requirePermission('grn:view'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);
    try {
      const guidance = await grnService.getGrnNumberGuidance(facilityId);
      res.status(200).json(guidance);
    } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to load GR number guidance');
    }
  },
);

// Get single GRN by ID (with child-ID scope-bypass protection)
grnRouter.get(
  '/grns/:grnId',
  requirePermission('grn:view'),
  requireFacilityScope(async (req) => grnService.resolveFacilityIdForGrn(getParamId(req.params.grnId))),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const grnId = getParamId(req.params.grnId);
      const grn = await grnService.getGrnById(grnId);
      if (!grn) {
        res.status(404).json({ error: 'GRN not found' });
        return;
      }
      res.status(200).json({ grn });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to get GRN');
    }
  },
);

// Get Inward Acknowledgement projection by GRN ID
grnRouter.get(
  '/grns/:grnId/acknowledgement',
  requirePermission('grn:view'),
  requireFacilityScope(async (req) => grnService.resolveFacilityIdForGrn(getParamId(req.params.grnId))),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const grnId = getParamId(req.params.grnId);
      const acknowledgement = await grnService.getAcknowledgementByGrnId(grnId);
      if (!acknowledgement) {
        res.status(404).json({ error: 'GRN not found' });
        return;
      }
      res.status(200).json({ acknowledgement });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to get GRN acknowledgement');
    }
  },
);

// Get GR Movement History (authoritative read-only passbook)
grnRouter.get(
  '/facilities/:facilityId/grns/:grnId/movement-history',
  requirePermission('grn:view'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);
    const grnId = getParamId(req.params.grnId);

    const grnFacilityId = await grnService.resolveFacilityIdForGrn(grnId);
    if (!grnFacilityId || grnFacilityId !== facilityId) {
      res.status(404).json({ error: `GRN '${grnId}' not found in facility '${facilityId}'` });
      return;
    }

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
  },
);

// Full edit of an inward receipt (authorized workflow, grn:correct).
grnRouter.patch(
  '/facilities/:facilityId/grns/:grnId',
  requirePermission('grn:correct'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);
    const grnId = getParamId(req.params.grnId);

    const grnFacilityId = await grnService.resolveFacilityIdForGrn(grnId);
    if (!grnFacilityId || grnFacilityId !== facilityId) {
      res.status(404).json({ error: `GRN '${grnId}' not found in facility '${facilityId}'` });
      return;
    }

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
  },
);

// Update GRN Loan/Bond Status (e.g. Loan Taken, Loan Cleared, Loan Not Taken)
grnRouter.patch(
  '/facilities/:facilityId/grns/:grnId/loan-status',
  requirePermission('grn:create'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);
    const grnId = getParamId(req.params.grnId);

    const grnFacilityId = await grnService.resolveFacilityIdForGrn(grnId);
    if (!grnFacilityId || grnFacilityId !== facilityId) {
      res.status(404).json({ error: `GRN '${grnId}' not found in facility '${facilityId}'` });
      return;
    }
    const parseResult = updateGrnLoanStatusSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
      return;
    }
    try {
      const grn = await grnService.updateLoanStatus(facilityId, grnId, parseResult.data, req.user!.userId);
      res.status(200).json({ grn });
    } catch (err: unknown) { sendServiceError(res, err, 'Updating GRN loan status failed'); }
  },
);

// Delete GRN (testing only — disabled in production)
grnRouter.delete(
  '/facilities/:facilityId/grns/:grnId',
  requirePermission('grn:delete'),
  requireFacilityScope(async (req) => grnService.resolveFacilityIdForGrn(getParamId(req.params.grnId))),
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);
    const grnId = getParamId(req.params.grnId);

    const grnFacilityId = await grnService.resolveFacilityIdForGrn(grnId);
    if (!grnFacilityId || grnFacilityId !== facilityId) {
      res.status(404).json({ error: `GRN '${grnId}' not found in facility '${facilityId}'` });
      return;
    }
    const parseResult = deleteGrnInputSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
      return;
    }
    if (parseResult.data.grnId !== grnId) {
      res.status(400).json({ error: `GRN ID mismatch between URL '${grnId}' and request body '${parseResult.data.grnId}'` });
      return;
    }
    try {
      const result = await grnService.deleteGrn(facilityId, parseResult.data, req.user!.userId);
      res.status(200).json(result);
    } catch (err: unknown) { handleGrnDeleteError(res, err); }
  },
);

