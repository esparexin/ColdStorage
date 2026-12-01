import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CustomerModel } from '../database/models/customer.model.js';
import { GrnModel } from '../database/models/grn.model.js';
import { InventoryTransactionModel } from '../database/models/inventory-transaction.model.js';
import { auditService } from '../modules/audit/audit.service.js';
import type { GrnService } from '../modules/grn/grn.service.js';
import { exportService } from '../modules/import-export/export.service.js';
import { executeGrnImport } from '../modules/import-export/handlers/grn-import.handler.js';

function createMockResponse(): Response {
  const stream = new PassThrough();
  return Object.assign(stream, {
    setHeader: vi.fn(),
    headersSent: false,
  }) as unknown as Response;
}

describe('PR 14 — CSV gpNumber/marks validation & export audit userId', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects GRN CSV rows with overlong gpNumber or marks before createGrn', async () => {
    vi.spyOn(CustomerModel, 'find').mockReturnValue({
      lean: () => ({ exec: async () => [{ id: 'cust-1', name: 'Ramesh' }] }),
    } as never);
    vi.spyOn(CommodityModel, 'find').mockReturnValue({
      lean: () => ({ exec: async () => [{ id: 'cmd-1', name: 'Potato', normalizedName: 'potato' }] }),
    } as never);
    vi.spyOn(auditService, 'log').mockResolvedValue(null);

    const createGrn = vi.fn().mockResolvedValue({ grn: { id: 'grn-1', grnNumber: '1001' } });
    const grnSvc = { createGrn } as unknown as GrnService;

    const today = new Date().toISOString().split('T')[0];
    const longGp = 'G'.repeat(41);
    const longMarks = 'M'.repeat(101);
    const csv = [
      'grnNumber,date,customerName,commodityName,chamber,bags,bagType,rentType,rentAmount,gpNumber,marks',
      `1001,${today},Ramesh,Potato,CH-1,50,S,Seasonal,2500,${longGp},VALID-MARK`,
      `1002,${today},Ramesh,Potato,CH-1,50,S,Seasonal,2500,GP-001,${longMarks}`,
    ].join('\n');

    const summary = await executeGrnImport('fac-1', csv, grnSvc, 'usr-imp');

    expect(summary.committed).toBe(0);
    expect(summary.rejected).toBe(2);
    expect(createGrn).not.toHaveBeenCalled();
    expect(summary.results[0].errors?.some((e) => e.startsWith('gpNumber:'))).toBe(true);
    expect(summary.results[1].errors?.some((e) => e.startsWith('marks:'))).toBe(true);
  });

  it('logs the acting userId (not SYSTEM) for exports', async () => {
    const logSpy = vi.spyOn(auditService, 'log').mockResolvedValue(null);
    vi.spyOn(InventoryTransactionModel, 'aggregate').mockResolvedValue([] as never);
    vi.spyOn(GrnModel, 'find').mockReturnValue({
      sort: () => ({
        lean: () => ({
          cursor: () => ({
            async *[Symbol.asyncIterator]() {},
            close: async () => {},
          }),
        }),
      }),
    } as never);

    await exportService.exportStockSummary('fac-1', createMockResponse(), 'usr-42');
    await exportService.exportGrns('fac-1', {}, createMockResponse(), 'usr-42');

    expect(logSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ eventType: 'EXPORT_EXECUTED', userId: 'usr-42', facilityId: 'fac-1' }),
    );
    expect(logSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ eventType: 'EXPORT_EXECUTED', userId: 'usr-42', facilityId: 'fac-1' }),
    );
  });
});
