import { describe, expect, it } from 'vitest';
import type { DeliveryChallan } from '@cold-storage/contracts';
import {
  filterUnsettledDeliveries,
  formatCollectModalHeader,
  resolveActiveCollectDelivery,
} from '../collectPayment.helper';

function makeDelivery(overrides: Partial<DeliveryChallan> = {}): DeliveryChallan {
  return {
    id: 'del-1',
    facilityId: 'fac-1',
    challanNumber: 'CHL-001',
    gpNumber: 'GP-001',
    date: new Date('2026-06-01'),
    grnId: 'grn-1',
    grnNumber: '0007',
    customerId: 'cust-1',
    customerName: 'Kalyan',
    commodityId: 'cmd-1',
    commodityName: 'Mirchi',
    chamber: 'CH-1',
    smallBags: 10,
    bigBags: 10,
    totalBags: 20,
    rentCharge: 1000,
    rentRemainingBalance: 1000,
    status: 'ISSUED',
    issuedBy: 'usr-1',
    createdAt: new Date('2026-06-01'),
    updatedAt: new Date('2026-06-01'),
    ...overrides,
  };
}

describe('collectPaymentModal helpers', () => {
  it('filters out reversed and settled deliveries', () => {
    const d1 = makeDelivery({ id: 'd1', rentRemainingBalance: 500 });
    const d2 = makeDelivery({ id: 'd2', status: 'REVERSED', rentRemainingBalance: 500 });
    const d3 = makeDelivery({ id: 'd3', rentCharge: 500, rentRemainingBalance: 0 });
    const d4 = makeDelivery({ id: 'd4', rentCharge: 800, rentRemainingBalance: undefined });

    expect(filterUnsettledDeliveries([d1, d2, d3, d4]).map((d) => d.id)).toEqual(['d1', 'd4']);
  });

  it('resolves active delivery from unsettled list or initial fallback', () => {
    const d1 = makeDelivery({ id: 'd1' });
    const fallback = makeDelivery({ id: 'd2' });

    expect(resolveActiveCollectDelivery([d1], '', fallback)).toBeNull();
    expect(resolveActiveCollectDelivery([d1], 'd1', fallback)?.id).toBe('d1');
    expect(resolveActiveCollectDelivery([d1], 'd2', fallback)?.id).toBe('d2');
  });

  it('formats modal header for single delivery, consolidated, and general modes', () => {
    const d1 = makeDelivery({ challanNumber: 'CHL-009', gpNumber: 'GP-009' });
    const account = { customerName: 'Kalyan', grnNumber: '0007' };

    expect(
      formatCollectModalHeader({ account, activeDelivery: d1, isConsolidated: false, unsettledCount: 1 }),
    ).toEqual({
      title: 'Collect Rent · Challan CHL-009',
      subtitle: 'Kalyan · 0007 · Gate Pass: GP-009',
    });

    expect(
      formatCollectModalHeader({ account, activeDelivery: null, isConsolidated: true, unsettledCount: 2 }),
    ).toEqual({
      title: 'Consolidated Rent Settlement · Grand Total',
      subtitle: 'Kalyan · 0007 · 2 Pending Bills',
    });

    expect(
      formatCollectModalHeader({ account, activeDelivery: null, isConsolidated: false, unsettledCount: 0 }),
    ).toEqual({
      title: 'Collect Rent & Issue Cash Memo',
      subtitle: 'Kalyan · 0007',
    });
  });
});
