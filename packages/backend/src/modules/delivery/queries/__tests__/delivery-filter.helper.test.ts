import { describe, expect, it } from 'vitest';
import type { DeliveryChallan } from '@cold-storage/contracts';
import {
  buildDeliveryBaseFilter,
  matchesDeliveryDerivedFilters,
} from '../delivery-filter.helper.js';

function makeChallan(overrides: Partial<DeliveryChallan> = {}): DeliveryChallan {
  return {
    id: 'del-1',
    facilityId: 'fac-1',
    challanNumber: 'CHL-0001',
    date: new Date('2026-10-05'),
    grnId: 'grn-1',
    grnNumber: '1001',
    customerId: 'cust-1',
    customerName: 'Kalyan Farmers',
    commodityId: 'cmd-1',
    commodityName: 'Wheat',
    chamber: 'CH-1',
    smallBags: 10,
    bigBags: 0,
    totalBags: 10,
    status: 'ISSUED',
    issuedBy: 'usr-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('delivery-filter.helper (server query filtering)', () => {
  it('builds base filter with ISSUED status and regex search for ACTIVE/DUE/CLOSED tabs', () => {
    const filter = buildDeliveryBaseFilter('fac-1', {
      page: 1,
      limit: 20,
      tab: 'DUE',
      search: 'CHL-01+',
    });

    expect(filter.facilityId).toBe('fac-1');
    expect(filter.status).toBe('ISSUED');
    expect(filter.$or).toBeDefined();
    const firstCond = (filter.$or as Array<{ challanNumber?: { $regex: string } }>)[0];
    expect(firstCond.challanNumber?.$regex).toBe('CHL-01\\+');
  });

  it('matches ACTIVE, CLOSED, DUE, and rentStatus filters identically to UI expectations', () => {
    const activeSettled = makeChallan({
      id: 'del-a',
      remainingTotalBags: 15,
      rentPaymentStatus: 'Settled',
      rentRemainingBalance: 0,
    });
    const closedDue = makeChallan({
      id: 'del-c',
      remainingTotalBags: 0,
      rentPaymentStatus: 'Not Settled',
      rentRemainingBalance: 1200,
    });

    expect(matchesDeliveryDerivedFilters(activeSettled, 'ACTIVE')).toBe(true);
    expect(matchesDeliveryDerivedFilters(activeSettled, 'CLOSED')).toBe(false);
    expect(matchesDeliveryDerivedFilters(closedDue, 'CLOSED', 'DUE')).toBe(true);
    expect(matchesDeliveryDerivedFilters(closedDue, 'DUE', 'SETTLED')).toBe(false);
  });
});
