import type { Request, Response } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import {
  createCommoditySchema,
  rentTypeSchema,
  resolveControllerRentType,
  updateCommoditySchema,
  upsertCommodityRateBatchSchema,
  upsertCommodityRateSchema,
} from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import { commodityService } from '../modules/commodities/commodity.service.js';
import { commodityRateService } from '../modules/commodities/commodity-rate.service.js';
import { sendServiceError } from '../utils/http-error.js';
import { getParamId } from '../utils/params.js';
import { validateOperationalDate } from '../modules/common/operational-date.helper.js';

function assertEffectiveDatesValid(dates: Array<Date | undefined>, res: Response): boolean {
  try {
    for (const d of dates) {
      if (d !== undefined) validateOperationalDate(d, { label: 'Effective' });
    }
    return true;
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid effectiveFrom date' });
    return false;
  }
}

export const commodityRouter = asyncRouter();

const actorFromReq = (req: Request) => ({
  userId: req.user?.userId,
  username: req.user?.username,
  userRole: req.user?.role,
  ipAddress: req.ip,
  userAgent: req.get('user-agent'),
});

commodityRouter.use(authenticate);
commodityRouter.use(requirePasswordChanged);

commodityRouter.post('/', requirePermission('commodity:manage'), async (req: Request, res: Response): Promise<void> => {
  const parseResult = createCommoditySchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
    return;
  }

  try {
    const commodity = await commodityService.createCommodity(parseResult.data, actorFromReq(req));
    res.status(201).json({ commodity });
  } catch (err: unknown) {
      sendServiceError(res, err, 'Commodity creation failed');
  }
});

commodityRouter.get('/', requirePermission('commodity:view'), async (_req: Request, res: Response): Promise<void> => {
  try {
    const commodities = await commodityService.listCommodities();
    res.status(200).json({ items: commodities, total: commodities.length });
  } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to list commodities');
  }
});

commodityRouter.get('/:commodityId', requirePermission('commodity:view'), async (req: Request, res: Response): Promise<void> => {
    try {
      const commodityId = getParamId(req.params.commodityId);
      const commodity = await commodityService.getCommodityById(commodityId);
      if (!commodity) {
        res.status(404).json({ error: 'Commodity not found' });
        return;
      }
      res.status(200).json({ commodity });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to get commodity');
    }
  },
);

/**
 * Price Controller lookup: active authoritative rate for one
 * (commodity, rent type) pair, or all pairs when `rentType` is omitted.
 * Read-only; historical GRN obligations are never derived here.
 */
commodityRouter.get('/:commodityId/rates', requirePermission('commodity:view'), async (req: Request, res: Response): Promise<void> => {
    try {
      const commodityId = getParamId(req.params.commodityId);
      const { rentType } = req.query;

      if (rentType !== undefined) {
        const parsedType = rentTypeSchema.safeParse(rentType);
        if (!parsedType.success) {
          res.status(400).json({ error: 'Validation failed', details: parsedType.error.flatten() });
          return;
        }
        const controllerType = resolveControllerRentType(parsedType.data);
        const rate = await commodityRateService.getRate(commodityId, controllerType);
        if (!rate) {
          res.status(404).json({ error: `No active ${parsedType.data} rate for commodity '${commodityId}'` });
          return;
        }
        res.status(200).json({ rate });
        return;
      }

      const [rates, comm] = await Promise.all([
        commodityRateService.listRates(commodityId),
        commodityService.getCommodityById(commodityId),
      ]);
      const hamaliRate = comm?.isHamaliApplicable ? (comm.hamaliRate ?? 0) : 0;
      res.status(200).json({ items: rates, total: rates.length, hamaliRate });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Failed to get commodity rates');
    }
  },
);

/**
 * Price Controller management: creates or replaces the authoritative rate
 * row for one (commodity, rent type) pair. Restricted to commodity managers.
 * Never reprices existing GRNs or payments.
 */
commodityRouter.put('/:commodityId/rates/batch', requirePermission('commodity:manage'), async (req: Request, res: Response): Promise<void> => {
    const commodityId = getParamId(req.params.commodityId);
    const parseResult = upsertCommodityRateBatchSchema.safeParse({
      commodityId,
      rates: req.body.rates ?? req.body,
      expectedUpdatedAt: req.body?.expectedUpdatedAt,
    });
    if (!parseResult.success) {
      res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
      return;
    }
    if (!assertEffectiveDatesValid(parseResult.data.rates.map((r) => r.effectiveFrom), res)) return;
    try {
      const rates = await commodityRateService.upsertRateBatch(
        commodityId,
        parseResult.data.rates.map((r) => ({ ...r, commodityId })),
        actorFromReq(req),
        parseResult.data.expectedUpdatedAt,
        { requireExpectedUpdatedAt: true },
      );
      res.status(200).json({ rates });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Commodity rate batch update failed');
    }
  },
);

commodityRouter.put('/:commodityId/rates', requirePermission('commodity:manage'), async (req: Request, res: Response): Promise<void> => {
    const commodityId = getParamId(req.params.commodityId);
    const parseResult = upsertCommodityRateSchema.safeParse({ ...req.body, commodityId });
    if (!parseResult.success) {
      res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
      return;
    }
    if (!assertEffectiveDatesValid([parseResult.data.effectiveFrom], res)) return;

    try {
      const rate = await commodityRateService.upsertRate(parseResult.data, actorFromReq(req), { requireExpectedUpdatedAt: true });
      res.status(200).json({ rate });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Commodity rate update failed');
    }
  },
);

commodityRouter.patch('/:commodityId', requirePermission('commodity:manage'), async (req: Request, res: Response): Promise<void> => {
    const parseResult = updateCommoditySchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
      return;
    }
    if (!assertEffectiveDatesValid([parseResult.data.effectiveFrom], res)) return;

    try {
      const commodityId = getParamId(req.params.commodityId);
      const updated = await commodityService.updateCommodity(commodityId, parseResult.data, actorFromReq(req));
      if (!updated) {
        res.status(404).json({ error: 'Commodity not found' });
        return;
      }
      res.status(200).json({ commodity: updated });
    } catch (err: unknown) {
      sendServiceError(res, err, 'Commodity update failed');
    }
  },
);
