import { afterEach, describe, expect, it, vi } from 'vitest';
import type mongoose from 'mongoose';
import { CommodityModel } from '../database/models/commodity.model.js';
import { CommodityRateModel } from '../database/models/commodity-rate.model.js';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { InternalMovementModel } from '../database/models/internal-movement.model.js';
import { counterService } from '../modules/common/counter.service.js';
import { buildTransferGrnUpdateFields } from '../modules/internal-movement/transfer-audit.helper.js';
import { resolveActiveStorageRent, resolveSettledThroughDate } from '../modules/internal-movement/movement-historical-rent.helper.js';
import { createTransferMovement } from '../modules/internal-movement/handlers/transfer-ownership.helper.js';
import { calculateTransferDues } from '../modules/internal-movement/handlers/transfer-ownership.rent.js';
import { insertInternalMovementChallanBill } from '../modules/internal-movement/movement-challan.helper.js';
import { rentExtensionRepository } from '../modules/rent/rent-extension.repository.js';
import { rentRepository } from '../modules/rent/rent.repository.js';

describe('Internal Movement & Hybrid Integrity Corrections (Unit)', () => {
  const session = {} as mongoose.ClientSession;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolveSettledThroughDate only advances completedRentThrough when completed periods settled and never regresses', () => {
    expect(resolveSettledThroughDate({
      effectiveRentType: 'Seasonal',
      inwardDate: '2026-04-01',
      movementDate: new Date('2026-06-15'),
      settled: true,
    })).toBeUndefined();

    expect(resolveSettledThroughDate({
      effectiveRentType: 'Seasonal',
      inwardDate: '2024-03-01',
      movementDate: new Date('2026-10-23'),
      settled: false,
    })).toBeUndefined();

    const through = new Date('2026-10-23');
    expect(resolveSettledThroughDate({
      effectiveRentType: 'Seasonal',
      inwardDate: '2024-03-01',
      movementDate: through,
      settled: true,
    })).toEqual(through);

    const earlier = new Date('2025-05-01');
    expect(resolveSettledThroughDate({
      effectiveRentType: 'Seasonal',
      inwardDate: '2024-03-01',
      movementDate: earlier,
      currentCompletedRentThrough: through,
      settled: true,
    })).toEqual(through);
  });

  it('resolves unpaid completed Hybrid dues during Ownership Transfer without skipping or double-charging', async () => {
    vi.spyOn(CommodityModel, 'findOne').mockReturnValue({
      lean: () => ({ exec: async () => ({ id: 'cmd-1', name: 'Mirchi', isHamaliApplicable: true, hamaliRate: 25 }) }),
    } as never);
    vi.spyOn(rentRepository, 'findPaymentsByGrnId').mockResolvedValue([]);
    vi.spyOn(rentRepository, 'getOutwardRentInfoForGrn').mockResolvedValue({
      total: 0, outwardHamali: 0, settlementHamali: 0, transferTotal: 0, sortTotal: 0, mergeTotal: 0, repackTotal: 0, earliestCreatedAt: null,
    });
    vi.spyOn(rentExtensionRepository, 'findExtensionsByGrn').mockResolvedValue([]);
    vi.spyOn(rentExtensionRepository, 'resolveTotalDue').mockResolvedValue(0);
    vi.spyOn(CommodityRateModel, 'find').mockReturnValue({
      lean: () => ({ exec: async () => [] }),
    } as never);
    vi.spyOn(DeliveryChallanModel, 'find').mockReturnValue({
      sort: () => ({ limit: () => ({ lean: () => ({ exec: async () => [] }) }) }),
    } as never);

    const baseGrn = {
      id: 'grn-h-1', grnNumber: '4001', date: new Date('2024-03-01'), rentType: 'Seasonal' as const,
      commodityId: 'cmd-1', bagType: 'Hybrid', bagPrice: 110, bags: 100, rentAmount: 0, hamaliRate: 25,
    };

    const unpaidDues = await calculateTransferDues({
      facilityId: 'fac-1', grn: baseGrn, bal: { total: 100 }, confSmall: 100, confBig: 0,
      isHybrid: true, movementDate: new Date('2026-10-23'), userId: 'usr-1', session,
      input: { grnId: 'grn-h-1', newCustomerId: 'cust-2', remarks: 'Hybrid unpaid transfer' } as never,
    });
    expect(unpaidDues.incrementalBillAmount).toBe(51000);
    expect(unpaidDues.transferHamaliShare).toBe(0);

    const alreadySettledDues = await calculateTransferDues({
      facilityId: 'fac-1', grn: { ...baseGrn, completedRentThrough: new Date('2026-10-23') } as never,
      bal: { total: 100 }, confSmall: 100, confBig: 0, isHybrid: true,
      movementDate: new Date('2026-12-27'), userId: 'usr-1', session,
      input: { grnId: 'grn-h-1', newCustomerId: 'cust-2', remarks: 'Hybrid already settled' } as never,
    });
    expect(alreadySettledDues.incrementalBillAmount).toBe(0);
  });

  it('projects continuing Hybrid active storage rent cleanly without requiring annual hybridRenewals', async () => {
    vi.spyOn(CommodityRateModel, 'findOne').mockReturnValue({
      lean: () => ({ exec: async () => null }),
    } as never);

    const projected = await resolveActiveStorageRent(
      { commodityId: 'cmd-1', bagType: 'Hybrid', date: new Date('2024-03-01'), hamaliRate: 25 },
      new Date('2026-12-27'),
      { rentType: 'Seasonal', resultingBagType: 'Hybrid', newTotalBags: 100, newSmallBags: 100, newBigBags: 0, bagPrice: 110, hamaliRate: 25, storageOnly: true },
      session,
    );
    expect(projected).toBe(8500);
  });

  it('omits unset optional fields instead of persisting null on movement bills and movement records', async () => {
    vi.spyOn(counterService, 'generateDeliveryChallanNumber').mockResolvedValueOnce('CHL-UNIT-1');
    const challanSpy = vi.spyOn(DeliveryChallanModel, 'create').mockResolvedValueOnce([{} as never]);
    await insertInternalMovementChallanBill({
      idPrefix: 'del-trf', facilityId: 'fac-1', grnId: 'grn-1', grnNumber: '0001',
      customerId: 'cust-1', customerName: 'Amar', commodityId: 'cmd-1', commodityName: 'Mirchi',
      chamber: 'CH-1', bagType: 'Hybrid', smallBags: 10, bigBags: 0, marks: null,
      rentCharge: 850, billScope: 'PRIOR_STOCK', remarks: 'Prior settlement', date: new Date('2026-10-23'), userId: 'usr-1', session,
    });
    const challanPayload = (challanSpy.mock.calls[0] as unknown as [Record<string, unknown>[]])[0][0];
    expect(challanPayload.movementId).toBeUndefined();
    expect(challanPayload.hamaliGenerationMode).toBeUndefined();
    expect(challanPayload.gpNumber).toBeUndefined();

    const movSpy = vi.spyOn(InternalMovementModel, 'create').mockResolvedValueOnce([{ toObject: () => ({}) } as never]);
    await createTransferMovement({
      movementId: 'mov-1', facilityId: 'fac-1', grn: { id: 'grn-1', grnNumber: '0001', customerId: 'c1', customerName: 'A' },
      newCustomer: { id: 'c2', name: 'B' }, bal: { total: 10 }, finalSmall: 10, finalBig: 0,
      finalChamber: 'CH-1', resultingBagType: 'Hybrid', transferInvoiceNumber: null,
      effectiveRentBal: { rentAmount: 0, totalPaid: 0, remainingBalance: 0, paymentStatus: 'Settled', rentState: 'SETTLED', isPartial: false },
      userId: 'usr-1', session, input: { grnId: 'grn-1', newCustomerId: 'c2', movementDate: new Date('2026-10-23'), remarks: 'Transfer' },
    });
    const movPayload = (movSpy.mock.calls[0] as unknown as [Record<string, unknown>[]])[0][0];
    expect(movPayload.referenceWeight).toBeUndefined();
    expect(movPayload.idempotencyKey).toBeUndefined();
    expect(movPayload.sourceBagPrice).toBeUndefined();
    expect(movPayload.transferInvoiceNumber).toBeUndefined();
  });

  it('preserves existing running rates during Transfer Without Repacking and binds new Hybrid rate on Transfer With Repacking', () => {
    const base = {
      newCustomer: { id: 'c-2', name: 'Buyer' }, finalChamber: 'CH-02', resultingBagType: 'Hybrid',
      finalBags: 40, finalSmall: 40, finalBig: 0, updatedRemarks: 'Transfer', effectiveObligation: 0, isHybrid: true, preserveHybridAgreement: true,
    };
    const preserved = buildTransferGrnUpdateFields({
      ...base, isExplicitRepack: false,
      input: { grnId: 'grn-1', newCustomerId: 'c-2', remarks: 'Without repack', sourceBagType: 'Hybrid', sourceBagPrice: 999 } as never,
    });
    expect(preserved.bagPrice).toBeUndefined();
    expect(preserved.smallBagPrice).toBeUndefined();

    const repacked = buildTransferGrnUpdateFields({
      ...base, isExplicitRepack: true,
      input: { grnId: 'grn-1', newCustomerId: 'c-2', isRepackSelected: true, resultingBagType: 'Hybrid', repackedQuantity: 40, repackBagPrice: 125, remarks: 'With repack' } as never,
    });
    expect(repacked.bagPrice).toBe(125);
    expect(repacked.smallBagPrice).toBe(125);
    expect(repacked.bigBagPrice).toBe(125);
  });
});
