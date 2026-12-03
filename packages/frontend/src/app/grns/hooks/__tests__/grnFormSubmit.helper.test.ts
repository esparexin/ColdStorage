import { describe, expect, it } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import { computeGrnFormDirty } from '../grnFormSubmit.helper';

const baseGrn = {
  id: 'grn-1',
  grnNumber: 'GRN-26-27-0001',
  facilityId: 'fac-1',
  customerId: 'cust-1',
  customerName: 'Ramesh Patel',
  commodityId: 'cmd-1',
  commodityName: 'Potato',
  date: new Date('2026-10-05T00:00:00Z'),
  chamber: 'CH-01',
  bags: 200,
  bagType: 'S',
  rentType: 'Seasonal',
  rentAmount: 5000,
  status: 'OPEN',
  inwardReceiptNumber: 'RCPT-26-27-0001',
  createdAt: new Date('2026-10-05T00:00:00Z'),
  updatedAt: new Date('2026-10-05T00:00:00Z'),
} as unknown as Grn;

describe('grnFormSubmit.helper - computeGrnFormDirty', () => {
  it('returns false in create mode when all fields are empty/default', () => {
    expect(
      computeGrnFormDirty({
        isEdit: false,
        structuralLocked: false,
        createCustomerId: '',
        createDate: '2026-10-05',
        createCommodityId: '',
        createChamber: '',
        createBags: '',
        createRentType: 'Seasonal',
        createGrnNumber: '   ',
        createPartyMark: '',
        createVehicleNumber: '',
        createRemarks: '',
        isBondForLoan: false,
      }),
    ).toBe(false);
  });

  it('returns true in create mode when any tracked field is entered', () => {
    expect(
      computeGrnFormDirty({
        isEdit: false,
        structuralLocked: false,
        createCustomerId: '',
        createDate: '2026-10-05',
        createCommodityId: '',
        createChamber: '',
        createBags: '',
        createRentType: 'Seasonal',
        createGrnNumber: '0042',
        createPartyMark: '',
        createVehicleNumber: '',
        createRemarks: '',
        isBondForLoan: false,
      }),
    ).toBe(true);
  });

  it('delegates to buildEditGrnPayload in edit mode', () => {
    expect(
      computeGrnFormDirty({
        isEdit: true,
        initialGrn: baseGrn,
        structuralLocked: false,
        createCustomerId: 'cust-1',
        createDate: '2026-10-05',
        createCommodityId: 'cmd-1',
        createChamber: 'CH-01',
        createBags: 200,
        createRentType: 'Seasonal',
        createGrnNumber: '0001',
        createPartyMark: '',
        createVehicleNumber: '',
        createRemarks: '',
        isBondForLoan: false,
      }),
    ).toBe(false);

    expect(
      computeGrnFormDirty({
        isEdit: true,
        initialGrn: baseGrn,
        structuralLocked: true,
        createCustomerId: 'cust-1',
        createDate: '2026-10-05',
        createCommodityId: 'cmd-1',
        createChamber: 'CH-02',
        createBags: 200,
        createRentType: 'Seasonal',
        createGrnNumber: '0001',
        createPartyMark: '',
        createVehicleNumber: '',
        createRemarks: '',
        isBondForLoan: false,
      }),
    ).toBe(true);
  });
});
