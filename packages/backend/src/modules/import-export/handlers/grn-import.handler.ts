import type {
  CreateGrnInput,
  ImportRowResult,
  ImportSummary,
} from '@cold-storage/contracts';
import { bagTypeSchema, createGrnSchema, rentTypeSchema } from '@cold-storage/contracts';
import { CommodityModel } from '../../../database/models/commodity.model.js';
import { CustomerModel } from '../../../database/models/customer.model.js';
import { auditService } from '../../audit/audit.service.js';
import type { GrnService } from '../../grn/grn.service.js';
import {
  GRN_IMPORT_ALLOWED_HEADERS,
  GRN_IMPORT_REQUIRED_HEADERS,
  parseAndValidateCsv,
  parseGrnCsvRows,
  parseOptionalFloat,
  parseOptionalInt,
} from '../csv-parser.helper.js';

export async function executeGrnImport(
  facilityId: string,
  csvContent: string | Buffer,
  grnServiceInstance: GrnService,
  userId: string,
): Promise<ImportSummary> {
  const { headers, dataRows } = parseAndValidateCsv(
    csvContent,
    GRN_IMPORT_REQUIRED_HEADERS,
    GRN_IMPORT_ALLOWED_HEADERS,
  );

  const parsedRows = parseGrnCsvRows(headers, dataRows);

  const uniqueCustomerNames = Array.from(
    new Set(parsedRows.map((r) => r.customerName).filter(Boolean)),
  );
  const uniqueCommodityNames = Array.from(
    new Set(parsedRows.map((r) => r.commodityName.toLowerCase()).filter(Boolean)),
  );
  const [customers, commodities] = await Promise.all([
    uniqueCustomerNames.length > 0
      ? CustomerModel.find(
          { facilityIds: facilityId, name: { $in: uniqueCustomerNames }, isActive: true },
          { id: 1, name: 1 },
        )
          .lean()
          .exec()
      : [],
    uniqueCommodityNames.length > 0
      ? CommodityModel.find(
          { normalizedName: { $in: uniqueCommodityNames }, isActive: true },
          { id: 1, name: 1, normalizedName: 1 },
        )
          .lean()
          .exec()
      : [],
  ]);

  const customerMap = new Map<string, string>(customers.map((c) => [c.name, c.id]));
  const commodityMap = new Map<string, string>(commodities.map((c) => [c.normalizedName, c.id]));

  const results: ImportRowResult[] = [];

  for (const row of parsedRows) {
    const rowErrors: string[] = [];

    const customerId = customerMap.get(row.customerName);
    if (!customerId) {
      rowErrors.push(`Customer '${row.customerName}' not found or inactive for this facility`);
    }

    const commodityId = commodityMap.get(row.commodityName.toLowerCase());
    if (!commodityId) {
      rowErrors.push(`Commodity '${row.commodityName}' not found or inactive`);
    }

    // Row-level business validation is delegated to the canonical createGrnSchema so the CSV
    // import path can never accept a row that the interactive GRN endpoint would reject.
    const rentMonths = row.rentType === 'Monthly' ? parseOptionalInt(row.rentMonthsStr) : null;
    const contractCheck = createGrnSchema.safeParse({
      grnNumber: row.grnNumber,
      date: row.date,
      customerId: customerId ?? 'unresolved-customer',
      commodityId: commodityId ?? 'unresolved-commodity',
      chamber: row.chamber,
      bags: parseInt(row.bagsStr, 10),
      bagType: bagTypeSchema.safeParse(row.bagType).data ?? row.bagType,
      smallBagWeight: parseOptionalFloat(row.smallBagWeightStr),
      bigBagWeight: parseOptionalFloat(row.bigBagWeightStr),
      rentType: rentTypeSchema.safeParse(row.rentType).data ?? row.rentType,
      rentMonths,
      rentAmount: parseFloat(row.rentAmountStr),
      gpNumber: row.gpNumber ?? null,
      marks: row.marks ?? null,
      vehicleNumber: row.vehicleNumber || null,
      remarks: row.remarks || null,
    });

    if (!contractCheck.success) {
      for (const issue of contractCheck.error.issues) {
        const field = issue.path.join('.') || 'row';
        rowErrors.push(`${field}: ${issue.message}`);
      }
    }

    if (rowErrors.length > 0 || !contractCheck.success) {
      results.push({
        row: row.rowNumber,
        status: 'rejected',
        errors: rowErrors.length > 0 ? rowErrors : ['Row failed contract validation'],
      });
      continue;
    }

    try {
      // The canonical schema output is authoritative, so imported rows carry exactly the
      // same coerced values an interactive GRN submission would have produced.
      const createGrnInput: CreateGrnInput = {
        ...contractCheck.data,
        customerId: customerId!,
        commodityId: commodityId!,
      };

      // Legacy import path preserved pending an approved CSV compatibility policy:
      // fail-open rate validation keeps historical rentAmount-only rows importable.
      const { grn } = await grnServiceInstance.createGrn(facilityId, createGrnInput, userId, {
        requireRates: false, historicalImport: true,
      });
      results.push({
        row: row.rowNumber,
        status: 'committed',
        id: grn.id,
        referenceNumber: grn.grnNumber,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'GRN creation failed';
      results.push({
        row: row.rowNumber,
        status: 'rejected',
        errors: [message],
      });
    }
  }

  const committed = results.filter((r) => r.status === 'committed').length;
  const rejected = results.filter((r) => r.status === 'rejected').length;

  await auditService.log({
    eventType: 'IMPORT_EXECUTED',
    severity: 'INFO',
    userId,
    facilityId,
    resource: 'import',
    resourceId: null,
    details: {
      entityType: 'grn',
      totalRows: dataRows.length,
      committed,
      rejected,
    },
  });

  return {
    totalRows: dataRows.length,
    committed,
    rejected,
    results,
  };
}
