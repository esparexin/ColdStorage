import type { Request, Response } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import {
  finalizeExtensionInputSchema,
  overrideExtensionInputSchema,
  recordRentPaymentInputSchema,
  rentSummariesQuerySchema,
  rentSummariesResponseSchema,
  storageOccupancyFilterSchema,
} from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { requireFacilityScope } from '../middleware/facility.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import { rentService } from '../modules/rent/rent.service.js';
import { rentExtensionRepository } from '../modules/rent/rent-extension.repository.js';
import { rentExtensionService } from '../modules/rent/rent-extension.service.js';
import { sendServiceError } from '../utils/http-error.js';
import { getParamId } from '../utils/params.js';
import { handleRentPaymentError, handleExtensionError } from './rent-route-errors.helper.js';

export const rentRouter = asyncRouter();
rentRouter.use(authenticate, requirePasswordChanged);

const facilityScope = requireFacilityScope((req) => getParamId(req.params.facilityId));

function parseOr400<T>(
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { flatten: () => unknown } } },
  input: unknown,
  res: Response,
): T | null {
  const result = schema.safeParse(input);
  if (!result.success) {
    res.status(400).json({ error: 'Validation failed', details: result.error.flatten() });
    return null;
  }
  return result.data;
}

rentRouter.post('/facilities/:facilityId/rent/collect', requirePermission('rent:collect'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  if (req.body && typeof req.body.facilityId === 'string' && req.body.facilityId !== facilityId) {
    res.status(400).json({
      error: `Payload facilityId '${req.body.facilityId}' does not match route facilityId '${facilityId}'`,
    });
    return;
  }
  const key = req.get('Idempotency-Key');
  if (key !== undefined && req.body?.idempotencyKey !== undefined && key !== req.body.idempotencyKey) {
    res.status(400).json({ error: 'Conflicting payment request keys' });
    return;
  }
  const payload = key === undefined ? req.body : { ...req.body, idempotencyKey: key };
  const input = parseOr400(recordRentPaymentInputSchema, payload, res);
  if (!input) return;
  const isConsolidated: unknown = req.body?.isConsolidated;
  if (isConsolidated !== undefined && typeof isConsolidated !== 'boolean') {
    res.status(400).json({ error: 'Validation failed' });
    return;
  }
  try {
    const payment = { ...input, isConsolidated };
    res.status(201).json(await rentService.recordPayment(facilityId, payment, req.user!.userId));
  } catch (err: unknown) {
    handleRentPaymentError(res, err, 'recordRentPayment');
  }
});

rentRouter.get('/facilities/:facilityId/rent/summaries', requirePermission('rent:view'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const query = parseOr400(rentSummariesQuerySchema, req.query, res);
  if (!query) return;
  try {
    const result = await rentService.getRentSummariesResponse(getParamId(req.params.facilityId), query);
    res.status(200).json(rentSummariesResponseSchema.parse(result));
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to retrieve rent summaries');
  }
});

rentRouter.get('/facilities/:facilityId/rent/grn/:identifier', requirePermission('rent:view'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  try {
    res.status(200).json(await rentService.getRentSummary(getParamId(req.params.facilityId), getParamId(req.params.identifier)));
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to retrieve rent summary');
  }
});

rentRouter.get('/facilities/:facilityId/rent/receipts/:receiptNumber/print', requirePermission('rent:print'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const receiptNumber = getParamId(req.params.receiptNumber);
  try {
    const html = await rentService.renderReceipt(facilityId, receiptNumber, req.user!.userId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'",
    );
    res.status(200).send(html);
  } catch (err: unknown) {
    sendServiceError(res, err, 'Receipt rendering failed');
  }
});

rentRouter.get('/facilities/:facilityId/rent/occupancy-report', requirePermission('rent:view'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const filter = parseOr400(storageOccupancyFilterSchema, req.query, res);
  if (!filter) return;
  try {
    res.status(200).json(await rentService.getStorageOccupancyAuditReport(facilityId, filter));
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to generate storage occupancy report');
  }
});

rentRouter.post('/facilities/:facilityId/rent/extensions/finalize', requirePermission('rent:extend'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const input = parseOr400(finalizeExtensionInputSchema, req.body, res);
  if (!input) return;
  try {
    const extension = await rentExtensionService.finalizeExtension(facilityId, input, req.user!.userId);
    res.status(201).json({ extension });
  } catch (err: unknown) {
    handleExtensionError(res, err, 'Extension finalization');
  }
});

rentRouter.patch('/facilities/:facilityId/rent/extensions/:extensionId/override', requirePermission('rent:extend'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const extensionId = getParamId(req.params.extensionId);
  const input = parseOr400(overrideExtensionInputSchema, req.body, res);
  if (!input) return;
  try {
    const extension = await rentExtensionService.overrideExtension(facilityId, extensionId, input, req.user!.userId);
    res.status(200).json({ extension });
  } catch (err: unknown) {
    handleExtensionError(res, err, 'Extension override');
  }
});

rentRouter.get('/facilities/:facilityId/rent/grn/:identifier/extensions', requirePermission('rent:view'), facilityScope, async (req: Request, res: Response): Promise<void> => {
  const facilityId = getParamId(req.params.facilityId);
  const identifier = getParamId(req.params.identifier);
  try {
    const grn = await rentService.resolveGrn(facilityId, identifier);
    const extensions = await rentExtensionRepository.findExtensionsByGrn(facilityId, grn.id);
    res.status(200).json({ extensions });
  } catch (err: unknown) {
    sendServiceError(res, err, 'Failed to retrieve rent extensions');
  }
});
