import type mongoose from 'mongoose';
import {
  resolveCommodityRateAtDate,
  resolveEffectiveGrnRentType,
  type RecordRentPaymentInput, type RecordRentPaymentResult,
  type RentReceiptDocumentDto, type RentSummariesQuery, type RentSummaryDto,
  type StorageOccupancyFilter, type RentType,
} from '@cold-storage/contracts';
import { GrnModel, type GrnDoc } from '../../database/models/grn.model.js';
import { readLedgerStockSnapshotsMany } from '../inventory/ledger-balance.js';
import { calculateGrnMonthlyOccupancyRent, calculateGrnSeasonalOccupancyRent } from '../common/occupancy-rent.js';
import { generateStorageOccupancyReport } from '../common/storage-audit-report.js';
import { renderRentReceiptTemplate } from '../documents/templates/rent-receipt.template.js';
import { getFacilitySubHeader, getVerifiedOrganization } from '../documents/document-headers.helper.js';
import { executeRecordPayment } from './handlers/record-payment.handler.js';
import { rentExtensionRepository } from './rent-extension.repository.js';
import { CHALLAN_SUMMARY_FIELDS, rentRepository, summarizeOutwardRentFromChallans } from './rent.repository.js';
import { buildPaginatedRentSummariesResult, buildRentSummary } from './rent-summary.helper.js';
import { CommodityModel } from '../../database/models/commodity.model.js';
import { CommodityRateModel } from '../../database/models/commodity-rate.model.js';
import { resolveReceiptDeliveryInfo } from './handlers/rent-receipt-delivery.helper.js';
import {
  formatReceiptComposition, resolveReceiptBillingCycle, resolveReceiptOperationInfo,
} from './handlers/rent-receipt-format.helper.js';
import { deriveDeliveryBillsFromChallans } from './delivery-bills.helper.js';

export class RentService {
  /**
   * Single canonical GRN resolver supporting either internal ID or operator-facing grnNumber
   * under strict facility scoping.
   */
  public async resolveGrn(
    facilityId: string,
    identifier: string,
    session?: mongoose.ClientSession,
  ): Promise<GrnDoc> {
    const grn = await GrnModel.findOne(
      {
        facilityId,
        $or: [{ id: identifier }, { grnNumber: identifier }],
      },
      null,
      { session },
    )
      .lean<GrnDoc>()
      .exec();

    if (!grn) {
      throw new Error(`GRN '${identifier}' not found in facility '${facilityId}'`);
    }

    return grn;
  }

  private async buildRentSummaryWithContext(facilityId: string, grn: GrnDoc) {
    const [payments, snapshotMap, extensions, challansByGrn, commodity] = await Promise.all([
      rentRepository.findPaymentsByGrnId(facilityId, grn.id),
      readLedgerStockSnapshotsMany(facilityId, [grn.id]),
      rentExtensionRepository.findExtensionsByGrn(facilityId, grn.id),
      rentRepository.findIssuedChallansByGrnIdsGrouped(facilityId, [grn.id]),
      CommodityModel.findOne({ id: grn.commodityId }).lean().exec(),
    ]);
    const challans = challansByGrn.get(grn.id) ?? [];
    const outwardInfo = summarizeOutwardRentFromChallans(challans);
    const snap = snapshotMap.get(grn.id);
    const delivered = snap?.netDelivered.total ?? 0;
    const remaining = snap?.balance.total ?? Math.max(0, grn.bags - delivered);
    const priorObl = (grn.rentAmount ?? 0) > 0 ? (grn.rentAmount ?? 0) : 0;
    const delBillsMap = deriveDeliveryBillsFromChallans([grn.id], challansByGrn, new Map([[grn.id, payments]]), new Map([[grn.id, priorObl]]));
    const hasNoAgreedRates = grn.smallBagPrice == null && grn.bigBagPrice == null && grn.bagPrice == null;
    const ctrlType = resolveEffectiveGrnRentType({ rentType: grn.rentType as RentType, inwardDate: grn.date }) === 'Monthly' ? 'Monthly' : 'Seasonal';
    const rateDoc = hasNoAgreedRates
      ? await CommodityRateModel.findOne({ commodityId: grn.commodityId, rentType: ctrlType, isActive: true }).lean().exec()
      : null;
    const fallbackRate = rateDoc ? resolveCommodityRateAtDate(rateDoc, grn.date) : null;
    const effectiveHamali = grn.hamaliRate ?? (commodity?.isHamaliApplicable ? commodity.hamaliRate : null) ?? null;
    const summary = buildRentSummary(
      grn, payments, extensions, delivered, remaining,
      outwardInfo.total, 0, outwardInfo.earliestCreatedAt,
      { smallRate: fallbackRate?.smallRate ?? 0, bigRate: fallbackRate?.bigRate ?? 0, hamaliRate: effectiveHamali },
      delBillsMap.get(grn.id) ?? [], outwardInfo.repackTotal, outwardInfo.transferTotal, outwardInfo.sortTotal, outwardInfo.mergeTotal, outwardInfo.outwardHamali, outwardInfo.settlementHamali,
    );
    return { summary, payments, challans };
  }

  /** Derives current rent summary, remaining balance, and payment history for a GRN. */
  public async getRentSummary(facilityId: string, identifier: string): Promise<RentSummaryDto> {
    const grn = await this.resolveGrn(facilityId, identifier);
    return (await this.buildRentSummaryWithContext(facilityId, grn)).summary;
  }

  /** Derives the rent summary for every GRN in a facility using batch queries. */
  public async getRentSummariesForFacility(facilityId: string, onlyGrnIds?: string[]): Promise<RentSummaryDto[]> {
    const grnSelect = 'id facilityId grnNumber customerId customerName commodityId commodityName chamber date bags bagType smallBags bigBags bagPrice smallBagPrice bigBagPrice totalBagsWeight rentType rentAmount hamaliRate hamaliAmount rentMonths remarks mergedIntoGrnId mergedIntoGrnNumber createdAt isCompositionVerified';
    const grns = await GrnModel.find(onlyGrnIds && onlyGrnIds.length > 0 ? { facilityId, id: { $in: onlyGrnIds } } : { facilityId })
      .select(grnSelect).sort({ date: -1, createdAt: -1 }).lean<GrnDoc[]>().exec();
    const grnIds = grns.map((g) => g.id);
    if (grnIds.length === 0) return [];
    const scoped = onlyGrnIds !== undefined;
    const commodityIds = Array.from(new Set(grns.map((g) => g.commodityId)));
    const needComm = grns.some((g) => g.hamaliRate == null);
    const needRate = grns.some((g) => g.smallBagPrice == null && g.bigBagPrice == null && g.bagPrice == null);

    const [paymentsByGrn, snapshotMap, extensionsByGrn, challansByGrn, commodityDocs, rateDocs] = await Promise.all([
      scoped ? rentRepository.findPaymentsByGrnIdsGrouped(facilityId, grnIds) : rentRepository.findPaymentsByFacilityGrouped(facilityId),
      readLedgerStockSnapshotsMany(facilityId, grnIds),
      scoped ? rentExtensionRepository.findExtensionsByGrnIdsGrouped(facilityId, grnIds) : rentExtensionRepository.findExtensionsByFacilityGrouped(facilityId),
      rentRepository.findIssuedChallansByGrnIdsGrouped(facilityId, scoped ? grnIds : undefined, undefined, CHALLAN_SUMMARY_FIELDS),
      needComm ? CommodityModel.find({ id: { $in: commodityIds } }).select('id isHamaliApplicable hamaliRate').lean().exec() : Promise.resolve([]),
      needRate ? CommodityRateModel.find({ commodityId: { $in: commodityIds }, isActive: true }).lean().exec() : Promise.resolve([]),
    ]);
    const commodityMap = new Map(commodityDocs.map((c) => [c.id, c]));
    const rateMap = new Map(rateDocs.map((r) => [`${r.commodityId}:${r.rentType}`, r]));
    const priorMap = new Map(grns.map((g) => [g.id, (g.rentAmount ?? 0) > 0 ? (g.rentAmount ?? 0) : 0]));
    const delBillsMap = deriveDeliveryBillsFromChallans(grnIds, challansByGrn, paymentsByGrn, priorMap);

    return grns.map((grn) => {
      const snap = snapshotMap.get(grn.id);
      const delivered = snap?.netDelivered.total ?? 0;
      const remaining = snap?.balance.total ?? Math.max(0, grn.bags - delivered);
      const comm = commodityMap.get(grn.commodityId);
      const outwardInfo = summarizeOutwardRentFromChallans(challansByGrn.get(grn.id) ?? []);
      const ctrlType = resolveEffectiveGrnRentType({ rentType: grn.rentType as RentType, inwardDate: grn.date }) === 'Monthly' ? 'Monthly' : 'Seasonal';
      const hasNoAgreedRates = grn.smallBagPrice == null && grn.bigBagPrice == null && grn.bagPrice == null;
      const rateDoc = hasNoAgreedRates ? rateMap.get(`${grn.commodityId}:${ctrlType}`) ?? null : null;
      const fallbackRate = rateDoc ? resolveCommodityRateAtDate(rateDoc, grn.date) : null;
      const effectiveHamali = grn.hamaliRate ?? (comm?.isHamaliApplicable ? comm.hamaliRate : null) ?? null;
      return buildRentSummary(
        grn, paymentsByGrn.get(grn.id) ?? [], extensionsByGrn.get(grn.id) ?? [], delivered, remaining,
        outwardInfo.total, 0, outwardInfo.earliestCreatedAt,
        { smallRate: fallbackRate?.smallRate ?? 0, bigRate: fallbackRate?.bigRate ?? 0, hamaliRate: effectiveHamali },
        delBillsMap.get(grn.id) ?? [], outwardInfo.repackTotal, outwardInfo.transferTotal, outwardInfo.sortTotal, outwardInfo.mergeTotal, outwardInfo.outwardHamali, outwardInfo.settlementHamali,
      );
    });
  }

  public async getRentSummariesResponse(facilityId: string, query?: RentSummariesQuery) {
    return buildPaginatedRentSummariesResult(await this.getRentSummariesForFacility(facilityId), query);
  }

  /**
   * Atomically records a rent payment transaction against a GRN using the established P5/P6
   * transactional write-lock pattern to strictly prevent concurrent over-collection.
   */
  public async recordPayment(
    facilityId: string,
    input: RecordRentPaymentInput,
    userId: string,
  ): Promise<RecordRentPaymentResult> {
    return executeRecordPayment(facilityId, input, userId, (fId, gId) => this.getRentSummary(fId, gId));
  }

  /**
   * Renders the authoritative printable HTML receipt for a confirmed rent payment.
   */
  public async renderReceipt(
    facilityId: string,
    receiptNumber: string,
    _userId: string,
  ): Promise<string> {
    const payment = await rentRepository.findByReceiptNumber(facilityId, receiptNumber);
    if (!payment) {
      throw new Error(`Receipt '${receiptNumber}' not found in facility '${facilityId}'`);
    }

    const grn = await GrnModel.findOne({ id: payment.grnId, facilityId }).lean<GrnDoc>().exec();
    if (!grn) {
      throw new Error(`GRN '${payment.grnId}' not found for receipt '${receiptNumber}'`);
    }

    const [{ summary, payments: grnPayments, challans: grnChallans }, organization, facility] = await Promise.all([
      this.buildRentSummaryWithContext(facilityId, grn),
      getVerifiedOrganization(),
      getFacilitySubHeader(facilityId),
    ]);
    const delInfo = await resolveReceiptDeliveryInfo(
      facilityId, payment.deliveryId, payment.challanNumber, payment.gpNumber,
      { paymentId: payment.id, grnId: grn.id, grn, preloadedChallans: grnChallans, preloadedPayments: grnPayments },
    );
    const netDeliveredBags = summary.deliveredBags ?? 0;
    const remainingBags = summary.remainingBags ?? Math.max(0, grn.bags - netDeliveredBags);
    const paidInFull = payment.amountPaid > 0 && payment.amountPaid === delInfo.deliveryObligation;
    const previousPaidAmount = Math.max(0, Number(((delInfo.deliveryPaid ?? summary.totalPaid) - payment.amountPaid).toFixed(2)));
    const billingCyclePeriod = resolveReceiptBillingCycle(
      grn.date, grn.rentType as RentType, payment.paymentDate, delInfo.deliveryDate,
    );

    const opInfo = resolveReceiptOperationInfo(payment.notes, grn.grnNumber);
    const isRepackingReceipt = Boolean(delInfo.isRepacking || opInfo.movementType === 'REPACKING');
    const isHamaliOnly = Boolean(
      isRepackingReceipt || opInfo.isHamaliOnly || payment.notes?.includes('Consignment Merge Hamali Labor'),
    );
    const repackingPreviousPaid = Math.max(0, Number(((delInfo.deliveryPaid ?? payment.amountPaid) - payment.amountPaid).toFixed(2)));
    const docDto: RentReceiptDocumentDto = {
      organization, facility, receiptNumber: payment.receiptNumber,
      grnNumber: grn.grnNumber, inwardReceiptNumber: grn.inwardReceiptNumber, inwardDate: grn.date,
      deliveryId: payment.deliveryId ?? undefined, challanNumber: delInfo.challanNumber, gpNumber: delInfo.gpNumber,
      deliveryDate: delInfo.deliveryDate, deliveryBags: delInfo.deliveryBags, date: payment.paymentDate,
      customerName: payment.customerName || grn.customerName, commodityName: grn.commodityName,
      chamber: grn.chamber, bagType: grn.bagType, inwardBags: grn.bags, deliveredBags: netDeliveredBags,
      remainingBags, bagPrice: grn.bagPrice ?? summary.bagPrice ?? null, smallBagPrice: grn.smallBagPrice ?? summary.smallBagPrice ?? null,
      bigBagPrice: grn.bigBagPrice ?? summary.bigBagPrice ?? null,
      rentType: resolveEffectiveGrnRentType({
        rentType: grn.rentType as RentType,
        inwardDate: grn.date,
        asOfDate: delInfo.deliveryDate ?? payment.paymentDate,
      }),
      rentMonths: grn.rentMonths ?? null,
      billingCyclePeriod: isRepackingReceipt ? 'Repacking' : isHamaliOnly ? 'Active Subscription Preserved (Rent: ₹0.00)' : billingCyclePeriod,
      totalRentObligation: isHamaliOnly ? (delInfo.deliveryObligation ?? payment.amountPaid) : (delInfo.deliveryObligation ?? summary.totalDue),
      previousPaidAmount: isRepackingReceipt ? repackingPreviousPaid : isHamaliOnly ? 0 : previousPaidAmount,
      amountPaid: payment.amountPaid, paymentMode: payment.paymentMode,
      remainingBalance: isRepackingReceipt ? (delInfo.deliveryRemaining ?? 0) : isHamaliOnly ? 0 : (delInfo.deliveryRemaining ?? summary.remainingBalance),
      paymentStatus: delInfo.deliveryRemaining != null ? (delInfo.deliveryRemaining === 0 ? 'Settled' : 'Not Settled') : isHamaliOnly || paidInFull ? 'Settled' : summary.paymentStatus, isPreview: false, notes: payment.notes,
      movementType: isRepackingReceipt ? 'REPACKING' : opInfo.movementType, operationDescription: isRepackingReceipt ? (opInfo.operationDescription || 'Repacking') : opInfo.operationDescription,
      previousStockBags: grn.bags,
      confirmedComposition: formatReceiptComposition(
        grn.bagType, grn.smallBags, grn.bigBags, delInfo.deliverySmallBags, delInfo.deliveryBigBags,
      ),
      traceDetails: delInfo.traceDetails || opInfo.traceDetails || (delInfo.challanNumber ? `Audit Trace: Challan=${delInfo.challanNumber} | Lot=${grn.grnNumber}` : undefined),
      creditedChallans: delInfo.creditedChallans,
      generatedAt: new Date(), generatedBy: payment.createdBy,
    };

    return renderRentReceiptTemplate(docDto);
  }

  public async getMonthlyOccupancyRent(facilityId: string, grnId: string, options?: { asOfDate?: Date }) {
    return calculateGrnMonthlyOccupancyRent(facilityId, grnId, options);
  }

  public async getSeasonalOccupancyRent(
    facilityId: string,
    grnId: string,
    options?: { seasonName?: string; seasonStart?: Date; seasonEnd?: Date },
  ) {
    return calculateGrnSeasonalOccupancyRent(facilityId, grnId, options);
  }

  public async getStorageOccupancyAuditReport(facilityId: string, filter?: StorageOccupancyFilter) {
    return generateStorageOccupancyReport(facilityId, filter);
  }
}

export const rentService = new RentService();
