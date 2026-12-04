import { describe, expect, it } from 'vitest';
import { buildTransferGrnUpdateFields } from '../modules/internal-movement/handlers/transfer-ownership.helper.js';

describe('Transfer Ownership Repacking Hamali Labor (Unit)', () => {
  const sampleCustomer = { id: 'cust-transferee-01', name: 'Sri Krishna Agro Traders' };
  const baseInput = {
    grnId: 'grn-001',
    newCustomerId: 'cust-transferee-01',
    movementDate: new Date('2026-11-20'),
    remarks: 'Buyer requested rebagging into standard 50kg bags',
  };

  it('preserves grn hamaliAmount and hamaliRate untouched when repacking labor is assessed via del-rpk- bill', () => {
    const fields = buildTransferGrnUpdateFields({
      newCustomer: sampleCustomer,
      finalChamber: 'CH-03',
      resultingBagType: 'S/B',
      finalBags: 120,
      finalSmall: 80,
      finalBig: 40,
      updatedRemarks: 'Transferred and repacked',
      referenceWeight: 6000,
      effectiveObligation: 0,
      isHybrid: false,
      existingGrnBags: 100,
      isExplicitRepack: true,
      input: {
        ...baseInput,
        repackedSmallBags: 80,
        repackedBigBags: 40,
      },
      repackHamaliCharge: 900,
      repackHamaliRate: 7.5,
    });

    expect(fields.customerId).toBe('cust-transferee-01');
    expect(fields.customerName).toBe('Sri Krishna Agro Traders');
    expect(fields.chamber).toBe('CH-03');
    expect(fields.bags).toBe(120);
    expect(fields.smallBags).toBe(80);
    expect(fields.bigBags).toBe(40);
    expect(fields.hamaliAmount).toBeUndefined();
    expect(fields.hamaliRate).toBeUndefined();
  });

  it('preserves original intake grn.bags after partial deliveries when no repacking occurs', () => {
    const fields = buildTransferGrnUpdateFields({
      newCustomer: sampleCustomer,
      finalChamber: 'CH-01',
      resultingBagType: 'S/B',
      finalBags: 40,
      finalSmall: 25,
      finalBig: 15,
      updatedRemarks: 'Partial stock transferred without repack',
      referenceWeight: null,
      effectiveObligation: 0,
      isHybrid: false,
      existingGrnBags: 100,
      isExplicitRepack: false,
      input: baseInput,
    });

    expect(fields.bags).toBe(100);
    expect(fields.smallBags).toBe(25);
    expect(fields.bigBags).toBe(15);
    expect(fields.hamaliAmount).toBeUndefined();
  });

  it('leaves hamaliAmount and hamaliRate untouched when transfer does not involve repacking labor', () => {
    const fields = buildTransferGrnUpdateFields({
      newCustomer: sampleCustomer,
      finalChamber: 'CH-01',
      resultingBagType: 'S/B',
      finalBags: 100,
      finalSmall: 60,
      finalBig: 40,
      updatedRemarks: 'Transferred as-is',
      referenceWeight: null,
      effectiveObligation: 0,
      isHybrid: false,
      input: baseInput,
      repackHamaliCharge: 0,
      repackHamaliRate: 0,
    });

    expect(fields.customerId).toBe('cust-transferee-01');
    expect(fields.bags).toBe(100);
    expect(fields.hamaliAmount).toBeUndefined();
    expect(fields.hamaliRate).toBeUndefined();
  });
});
