import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Grn } from '@cold-storage/contracts';
import * as fetchGrnsLib from '../../../../lib/fetch-facility-grns';

vi.mock('@/lib/api-client', async () => import('../../../../lib/api-client'));
vi.mock('@/lib/fetch-facility-grns', async () => import('../../../../lib/fetch-facility-grns'));

const { fetchAvailableOpenGrns } = await import('../deliveryFormLoader.helper');

const makeGrn = (overrides: Partial<Grn> = {}): Grn => ({
  id: 'grn-1',
  facilityId: 'fac-1',
  grnNumber: '0001',
  inwardReceiptNumber: 'RCPT-26-27-0001',
  date: new Date('2026-04-01T00:00:00Z'),
  customerId: 'cust-1',
  customerName: 'Ramesh Traders',
  commodityId: 'com-1',
  commodityName: 'Potato',
  chamber: 'A',
  bagType: 'S/B',
  smallBags: 0,
  bigBags: 0,
  bags: 50,
  closingBags: 50,
  rentType: 'Seasonal',
  rentAmount: 0,
  status: 'OPEN',
  createdBy: 'u-1',
  createdAt: new Date('2026-04-01T00:00:00Z'),
  updatedAt: new Date('2026-04-01T00:00:00Z'),
  ...overrides,
} as Grn);

describe('Outward eligible GRN loader error propagation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('filters positive closing stock on success and distinguishes empty, permission, server, and network failures', async () => {
    vi.spyOn(fetchGrnsLib, 'fetchAllFacilityGrns')
      .mockResolvedValueOnce({
        ok: true,
        items: [makeGrn({ id: 'g-1', closingBags: 25 }), makeGrn({ id: 'g-zero', closingBags: 0 })],
      })
      .mockResolvedValueOnce({ ok: true, items: [] })
      .mockResolvedValueOnce({ ok: false, error: 'You do not have permission to perform this action.' })
      .mockResolvedValueOnce({ ok: false, error: 'Server is temporarily unavailable. Please try again later.' })
      .mockRejectedValueOnce(new Error('Network request failed'));

    const okRes = await fetchAvailableOpenGrns('fac-1');
    expect(okRes).toMatchObject({ ok: true });
    if (okRes.ok) expect(okRes.items.map((g) => g.id)).toEqual(['g-1']);

    expect(await fetchAvailableOpenGrns('fac-1')).toEqual({ ok: true, items: [] });
    expect(await fetchAvailableOpenGrns('fac-1')).toEqual({
      ok: false,
      error: 'You do not have permission to perform this action.',
    });
    expect(await fetchAvailableOpenGrns('fac-1')).toEqual({
      ok: false,
      error: 'Server is temporarily unavailable. Please try again later.',
    });
    expect(await fetchAvailableOpenGrns('fac-1')).toEqual({
      ok: false,
      error: 'Network request failed',
    });
  });
});
