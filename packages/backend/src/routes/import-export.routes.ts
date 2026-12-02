import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { asyncRouter } from '../utils/async-handler.js';
import multer from 'multer';
import { exportDateRangeQuerySchema, stockSummaryExportQuerySchema } from '@cold-storage/contracts';
import { authenticate, requirePasswordChanged } from '../middleware/auth.middleware.js';
import { requireFacilityScope } from '../middleware/facility.middleware.js';
import { exportRateLimiter, mutationsRateLimiter } from '../middleware/rate-limiter.middleware.js';
import { requirePermission } from '../middleware/rbac.middleware.js';
import { exportService } from '../modules/import-export/export.service.js';
import { importService } from '../modules/import-export/import.service.js';
import { sendInternalError } from '../utils/http-error.js';
import { getParamId } from '../utils/params.js';

export const importExportRouter = asyncRouter();

importExportRouter.use(authenticate);
importExportRouter.use(requirePasswordChanged);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024, // 2MB
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.csv') {
      return cb(new Error('INVALID_FILE_EXTENSION: Only .csv files are supported'));
    }
    const allowedMimes = [
      'text/csv',
      'application/vnd.ms-excel',
      'text/plain',
      'application/csv',
      'text/x-csv',
      'application/x-csv',
    ];
    if (!allowedMimes.includes(file.mimetype.toLowerCase())) {
      return cb(new Error('INVALID_MIME_TYPE: File MIME type must be text/csv'));
    }
    cb(null, true);
  },
});

const uploadSingleCsv = (req: Request, res: Response, next: NextFunction): void => {
  const handler = upload.single('file') as unknown as (
    req: Request,
    res: Response,
    next: (err?: unknown) => void,
  ) => void;
  handler(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        const error = err.code === 'LIMIT_FILE_SIZE'
          ? 'File size exceeds 2 MB limit'
          : err.code === 'LIMIT_UNEXPECTED_FILE'
            ? "Multipart form field name must be 'file'"
            : err.message;
        res.status(400).json({ error });
        return;
      }
      const message = err instanceof Error ? err.message : 'File upload error';
      res.status(400).json({ error: message });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: "No file uploaded or multipart form field name is not 'file'" });
      return;
    }

    next();
  });
};

type DateRangeQuery = ReturnType<typeof exportDateRangeQuerySchema.parse>;

const IMPORT_ROUTES: Array<{
  path: string;
  run: (facilityId: string, buffer: Buffer, userId: string) => Promise<unknown>;
  fallbackError: string;
}> = [
  {
    path: '/facilities/:facilityId/import/customers',
    run: (facilityId, buffer, userId) => importService.importCustomers(facilityId, buffer, userId),
    fallbackError: 'Customer import failed',
  },
  {
    path: '/facilities/:facilityId/import/grns',
    run: (facilityId, buffer, userId) => importService.importGrns(facilityId, buffer, userId),
    fallbackError: 'GRN import failed',
  },
];

for (const route of IMPORT_ROUTES) {
  importExportRouter.post(
    route.path,
    requirePermission('import:execute'),
    requireFacilityScope((req) => getParamId(req.params.facilityId)),
    mutationsRateLimiter,
    uploadSingleCsv,
    async (req: Request, res: Response): Promise<void> => {
      const facilityId = getParamId(req.params.facilityId);
      try {
        const summary = await route.run(facilityId, req.file!.buffer, req.user!.userId);
        res.status(200).json(summary);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : route.fallbackError;
        res.status(400).json({ error: message });
      }
    },
  );
}

const DATE_RANGE_EXPORT_ROUTES: Array<{
  path: string;
  run: (facilityId: string, query: DateRangeQuery, res: Response, userId: string) => Promise<void>;
}> = [
  {
    path: '/facilities/:facilityId/export/grns',
    run: (facilityId, query, res, userId) => exportService.exportGrns(facilityId, query, res, userId),
  },
  {
    path: '/facilities/:facilityId/export/deliveries',
    run: (facilityId, query, res, userId) => exportService.exportDeliveries(facilityId, query, res, userId),
  },
  {
    path: '/facilities/:facilityId/export/inventory-ledger',
    run: (facilityId, query, res, userId) => exportService.exportInventoryLedger(facilityId, query, res, userId),
  },
  {
    path: '/facilities/:facilityId/export/customers',
    run: (facilityId, query, res, userId) => exportService.exportCustomers(facilityId, query, res, userId),
  },
];

for (const route of DATE_RANGE_EXPORT_ROUTES) {
  importExportRouter.get(
    route.path,
    requirePermission('export:execute'),
    requireFacilityScope((req) => getParamId(req.params.facilityId)),
    exportRateLimiter,
    async (req: Request, res: Response): Promise<void> => {
      const facilityId = getParamId(req.params.facilityId);
      const parseResult = exportDateRangeQuerySchema.safeParse(req.query);
      if (!parseResult.success) {
        res.status(400).json({ error: 'Validation failed', details: parseResult.error.flatten() });
        return;
      }
      try {
        await route.run(facilityId, parseResult.data, res, req.user!.userId);
      } catch (err: unknown) {
        if (!res.headersSent) sendInternalError(res, err, 'Export failed');
      }
    },
  );
}

/**
 * GET /facilities/:facilityId/export/stock-summary
 */
importExportRouter.get(
  '/facilities/:facilityId/export/stock-summary',
  requirePermission('export:execute'),
  requireFacilityScope((req) => getParamId(req.params.facilityId)),
  exportRateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const facilityId = getParamId(req.params.facilityId);
    const parseResult = stockSummaryExportQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      res.status(400).json({
        error: 'Stock summary export does not accept date filter query parameters',
        details: parseResult.error.flatten(),
      });
      return;
    }
    try {
      await exportService.exportStockSummary(facilityId, res, req.user!.userId);
    } catch (err: unknown) {
      if (!res.headersSent) sendInternalError(res, err, 'Export failed');
    }
  },
);
