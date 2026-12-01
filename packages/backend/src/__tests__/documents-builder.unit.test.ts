import { describe, expect, it } from 'vitest';
import { resolveSortingOriginalBagSplit } from '../modules/documents/sorting-invoice.builder.js';
import { resolveTransferDeedSettlement } from '../modules/documents/transfer-deed.builder.js';
import { renderTransferDeedTemplate } from '../modules/documents/templates/transfer-deed.template.js';

describe('Document Builder Split & Settlement Helpers (Unit)', () => {
  describe('resolveSortingOriginalBagSplit', () => {
    it('resolves exact outward Small/Big split instead of hardcoding originalBigBags to 0', () => {
      expect(
        resolveSortingOriginalBagSplit({
          originalBagType: 'S/B',
          originalBags: 200,
          variance: 0,
          outwardSmall: 80,
          outwardBig: 120,
        }),
      ).toEqual({ originalSmallBags: 80, originalBigBags: 120 });
    });

    it('falls back to matching GRN split or 1:1 moved split when outward leg is unavailable', () => {
      expect(
        resolveSortingOriginalBagSplit({
          originalBagType: 'S/B',
          originalBags: 100,
          variance: 0,
          grnSmall: 35,
          grnBig: 65,
        }),
      ).toEqual({ originalSmallBags: 35, originalBigBags: 65 });

      expect(
        resolveSortingOriginalBagSplit({
          originalBagType: 'S/B',
          originalBags: 100,
          variance: 0,
          movedSmall: 0,
          movedBig: 100,
        }),
      ).toEqual({ originalSmallBags: 0, originalBigBags: 100 });
    });

    it('returns zero splits for Hybrid lots', () => {
      expect(
        resolveSortingOriginalBagSplit({
          originalBagType: 'Hybrid',
          originalBags: 120,
          variance: 0,
          outwardSmall: 120,
          outwardBig: 0,
        }),
      ).toEqual({ originalSmallBags: 0, originalBigBags: 0 });
    });
  });

  describe('resolveTransferDeedSettlement', () => {
    it('renders Seller billing notice when SETTLE_NOW generates a Seller challan', () => {
      const settlement = resolveTransferDeedSettlement({
        remainingBalance: 5000,
        totalPaid: 0,
        fromCustomerId: 'cust-seller',
        settlementChallan: { customerId: 'cust-seller', challanNumber: 'DC-2026-0091' },
      });
      expect(settlement).toEqual({
        paymentDecision: 'SETTLE_NOW',
        settledAmount: 0,
        rentReceiptNumber: 'DC-2026-0091',
        carriedRentAmount: 5000,
      });

      const html = renderTransferDeedTemplate({
        organization: {
          orgName: 'Apex Cold Chain Systems',
          address: 'Main Road, Guntur',
          contact: '+91 98480 12345',
          gstin: '37AAAAA0000A1Z5',
          printFooter: 'Cold Storage Management System',
          timezone: 'Asia/Kolkata',
        },
        facility: {
          facilityId: 'fac-001',
          facilityName: 'Sri Krishna Cold Storage',
          facilityCode: 'SKCS-01',
          facilityAddress: 'NH-16, Guntur, AP',
        },
        transferInvoiceNumber: 'TRF-INV-2026-0044',
        movementDate: new Date('2026-11-05T10:00:00.000Z'),
        grnNumber: 'GRN-009',
        commodityName: 'Dry Red Chilli',
        chamber: 'Chamber 1',
        storageMark: 'GRN-009',
        sellerId: 'cust-seller',
        sellerName: 'Venkata Ramana',
        buyerId: 'cust-buyer',
        buyerName: 'Narayana Traders',
        transferredBags: 50,
        smallBags: 30,
        bigBags: 20,
        bagType: 'S/B',
        isHybrid: false,
        transferFeeCharged: 0,
        feePayer: null,
        repackHamaliCharge: 0,
        repackHamaliRate: 0,
        repackHamaliBags: 0,
        ...settlement,
        totalRentObligation: 5000,
        remarks: 'Billed to seller',
        generatedAt: new Date('2026-11-05T12:00:00.000Z'),
        generatedBy: 'Manager Rao',
      });

      expect(html).toContain('Bill Generated Against Seller: ₹5000.00 (Bill #DC-2026-0091)');
      expect(html).not.toContain('carried forward to Buyer');
    });

    it('keeps AGREED_PENDING carry-forward to Buyer when prior partial payments exist', () => {
      const settlement = resolveTransferDeedSettlement({
        remainingBalance: 3500,
        totalPaid: 1500,
        fromCustomerId: 'cust-seller',
        settlementChallan: { customerId: 'cust-buyer', challanNumber: 'DC-2026-0092' },
      });
      expect(settlement).toEqual({
        paymentDecision: 'AGREED_PENDING',
        settledAmount: 1500,
        rentReceiptNumber: null,
        carriedRentAmount: 3500,
      });
    });
  });
});
