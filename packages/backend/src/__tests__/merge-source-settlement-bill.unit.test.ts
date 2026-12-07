import { describe, expect, it, vi } from 'vitest';
import type mongoose from 'mongoose';
import { DeliveryChallanModel } from '../database/models/delivery-challan.model.js';
import { counterService } from '../modules/common/counter.service.js';
import { createMergeSourceSettlementBill } from '../modules/internal-movement/handlers/merge-source-settlement-bill.helper.js';
import type { MergeSourceGrn, SourceRentResolution } from '../modules/internal-movement/handlers/merge-grn.helper.js';

describe('createMergeSourceSettlementBill (Unit)', () => {
  const mockSession = {} as mongoose.ClientSession;

  const mockSourceGrn: MergeSourceGrn = {
    id: 'grn-src-5010',
    grnNumber: '5010',
    inwardReceiptNumber: 'RCPT-23-24-5010',
    date: new Date('2023-12-31'),
    customerId: 'cust-balaji',
    customerName: 'Balaji',
    commodityId: 'cmd-mirchi',
    commodityName: 'Guntur Mirchi',
    chamber: 'CH-02',
    bagType: 'S/B',
    rentType: 'Seasonal',
    rentAmount: 860,
    bags: 2,
    smallBags: 2,
    bigBags: 0,
    status: 'OPEN',
  };

  const mockRentResolution: SourceRentResolution = {
    effectiveRentAmount: 860,
    totalPaid: 0,
    sourceTotalDue: 910,
    rentBal: {
      rentAmount: 910,
      totalPaid: 0,
      remainingBalance: 910,
      paymentStatus: 'Not Settled',
      rentState: 'PENDING',
      isPartial: false,
    },
    isSameSeason: false,
    isPendingVerification: false,
    paidAmount: 0,
  };

  it('returns null when ledgerBalance total is zero', async () => {
    const result = await createMergeSourceSettlementBill({
      facilityId: 'fac-1',
      sourceGrn: mockSourceGrn,
      targetGrnNumber: '5009',
      movementDate: new Date('2026-11-28'),
      ledgerBalance: { total: 0, smallBags: 0, bigBags: 0 },
      rentResolution: mockRentResolution,
      resolvedBagType: 'S/B',
      userId: 'usr-admin',
      session: mockSession,
    });

    expect(result).toBeNull();
  });

  it('creates an authoritative settlement delivery challan for S/B source lot', async () => {
    vi.spyOn(counterService, 'generateDeliveryChallanNumber').mockResolvedValueOnce('CHL-26-27-0099');
    const createSpy = vi.spyOn(DeliveryChallanModel, 'create').mockResolvedValueOnce([{} as never]);

    const result = await createMergeSourceSettlementBill({
      facilityId: 'fac-1',
      sourceGrn: mockSourceGrn,
      targetGrnNumber: '5009',
      movementDate: new Date('2026-11-28'),
      ledgerBalance: { total: 2, smallBags: 2, bigBags: 0 },
      rentResolution: mockRentResolution,
      resolvedBagType: 'S/B',
      userId: 'usr-admin',
      session: mockSession,
    });

    expect(result).toEqual({
      deliveryId: expect.stringMatching(/^del-mrg-/),
      challanNumber: 'CHL-26-27-0099',
    });
    expect(createSpy).toHaveBeenCalledTimes(1);
    const rawCalls = createSpy.mock.calls as unknown as [Record<string, unknown>[]][];
    const payload = rawCalls[0][0][0];
    expect(payload.facilityId).toBe('fac-1');
    expect(payload.challanNumber).toBe('CHL-26-27-0099');
    expect(payload.grnId).toBe('grn-src-5010');
    expect(payload.grnNumber).toBe('5010');
    expect(payload.customerName).toBe('Balaji');
    expect(payload.commodityName).toBe('Guntur Mirchi');
    expect(payload.smallBags).toBe(2);
    expect(payload.bigBags).toBe(0);
    expect(payload.rentCharge).toBe(910);
    expect(payload.status).toBe('ISSUED');
    expect(payload.remarks).toBe('Consignment Merge Settlement into GRN 5009');
  });

  it('allocates total bags to smallBags for Hybrid source lot to satisfy schema validation', async () => {
    vi.spyOn(counterService, 'generateDeliveryChallanNumber').mockResolvedValueOnce('CHL-26-27-0100');
    const createSpy = vi.spyOn(DeliveryChallanModel, 'create').mockResolvedValueOnce([{} as never]);

    const result = await createMergeSourceSettlementBill({
      facilityId: 'fac-1',
      sourceGrn: { ...mockSourceGrn, bagType: 'Hybrid' },
      targetGrnNumber: '5009',
      movementDate: new Date('2026-11-28'),
      ledgerBalance: { total: 5, smallBags: 0, bigBags: 0 },
      rentResolution: { ...mockRentResolution, effectiveRentAmount: 1250, sourceTotalDue: 1250 },
      resolvedBagType: 'Hybrid',
      userId: 'usr-admin',
      session: mockSession,
    });

    expect(result).toEqual({
      deliveryId: expect.stringMatching(/^del-mrg-/),
      challanNumber: 'CHL-26-27-0100',
    });
    const rawCalls = createSpy.mock.calls as unknown as [Record<string, unknown>[]][];
    const payload = rawCalls[0][0][0];
    expect(payload.bagType).toBe('Hybrid');
    expect(payload.smallBags).toBe(5);
    expect(payload.bigBags).toBe(0);
    expect(payload.rentCharge).toBe(1250);
  });

  it('issues a numbered ₹0 Settled del-mrg- challan when total billable charge is zero', async () => {
    vi.spyOn(counterService, 'generateDeliveryChallanNumber').mockResolvedValueOnce('CHL-26-27-0101');
    const createSpy = vi.spyOn(DeliveryChallanModel, 'create').mockResolvedValueOnce([{} as never]);
    const result = await createMergeSourceSettlementBill({
      facilityId: 'fac-1',
      sourceGrn: { ...mockSourceGrn, rentAmount: 0 },
      targetGrnNumber: '5009',
      movementDate: new Date('2026-11-28'),
      ledgerBalance: { total: 2, smallBags: 2, bigBags: 0 },
      rentResolution: { ...mockRentResolution, effectiveRentAmount: 0, sourceTotalDue: 0 },
      resolvedBagType: 'S/B',
      userId: 'usr-admin',
      session: mockSession,
    });
    expect(result).toEqual({
      deliveryId: expect.stringMatching(/^del-mrg-/),
      challanNumber: 'CHL-26-27-0101',
    });
    expect(createSpy).toHaveBeenCalledTimes(1);
    const payload = (createSpy.mock.calls as unknown as [Record<string, unknown>[]][])[0][0][0];
    expect(payload.rentCharge).toBe(0);
    expect(payload.gpNumber).toBeNull();
    expect(payload.status).toBe('ISSUED');
  });
});
