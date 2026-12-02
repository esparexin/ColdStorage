import type { Response } from 'express';
import { InventoryTransactionModel } from '../../../database/models/inventory-transaction.model.js';
import { auditService } from '../../audit/audit.service.js';
import { ledgerSignedQuantity } from '../../inventory/ledger-polarity.js';
import { CsvSerializer } from '../csv.serializer.js';
import { sanitizeExportFilename } from '../csv-stream.helper.js';

/**
 * Stock summary reports stock held per free-text chamber label. There is no capacity,
 * availability or utilization column because chamber is a label, not a capacity-managed slot.
 *
 * The balance comes from the ledger alone. There used to be a second formula for facilities
 * that had never recorded a delivery; it existed only because the inward leg was missing, and
 * keeping it meant the same report could answer two different numbers.
 */
export async function exportStockSummary(
  facilityId: string,
  res: Response,
  userId?: string,
): Promise<void> {
  await auditService.log({
    eventType: 'EXPORT_EXECUTED',
    severity: 'INFO',
    userId: userId ?? 'SYSTEM',
    facilityId,
    resource: 'export',
    resourceId: null,
    details: { entityType: 'stock_summary' },
  });

  const stockByChamber = await InventoryTransactionModel.aggregate<{
    _id: string;
    totalBags: number;
  }>([
    { $match: { facilityId } },
    { $group: { _id: '$chamber', totalBags: { $sum: ledgerSignedQuantity } } },
    { $match: { totalBags: { $gt: 0 } } },
    { $sort: { totalBags: -1 } },
  ]);

  const headers = ['chamber', 'totalBags'];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  const safeFilename = sanitizeExportFilename(`stock-summary-${facilityId}.csv`);
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);

  res.write(CsvSerializer.serializeRow(headers));

  for (const row of stockByChamber) {
    res.write(CsvSerializer.serializeRow([row._id, row.totalBags]));
  }

  res.end();
}