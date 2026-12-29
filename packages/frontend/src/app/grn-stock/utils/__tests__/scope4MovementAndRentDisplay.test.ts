import { describe, expect, it } from 'vitest';
import type { DeliveryChallan, GrnMovementEntry, RentSummaryDto } from '@cold-storage/contracts';
import { parseMovementRow } from '../grnMovementView.helper';
import { renderGrnStockHtml } from '../renderGrnStockHtml';
import { formatRentRowBagSummary } from '../../../rent/hooks/rentTableRows.helper';
import {
  categorizeOutwardBags,
  formatGatePassBagSummary,
  formatOutwardBagBreakdown,
  resolveOutwardEffectiveBagType,
} from '../../../rent/hooks/rentDeliveries.helper';

const baseEntry = (overrides: Partial<GrnMovementEntry>): GrnMovementEntry => ({
  date: new Date('2026-04-05T00:00:00Z'),
  grnId: 'grn-1',
  grnNumber: '4203',
  type: 'INWARD',
  openingBags: 0,
  receivedBags: 20,
  deliveredBags: 0,
  closingBags: 20,
  ...overrides,
});

describe('Scope 4 GRN Movement & Rent Table Display Consistency', () => {
  it('preserves Unclassified N/A and historical S/B outward splits even when current GRN bagType is Hybrid', () => {
    const inwardUnclass = parseMovementRow(
      baseEntry({ type: 'INWARD', bagType: 'S/B', smallBags: null, bigBags: null, receivedBags: 20, closingBags: 20 }),
      'Hybrid',
    );
    expect(inwardUnclass.smallDisplay).toBe('N/A');
    expect(inwardUnclass.bigDisplay).toBe('N/A');
    expect(inwardUnclass.hybridDisplay).toBe('N/A');
    expect(inwardUnclass.totalDisplay).toBe('20');

    const pastSbOutward = parseMovementRow(
      baseEntry({
        type: 'PARTIAL_OUTWARD', bagType: 'S/B', smallBags: 3, bigBags: 2,
        openingBags: 20, receivedBags: 0, deliveredBags: 5, closingBags: 15, gpNumber: 'GP-1',
      }),
      'Hybrid',
    );
    expect(pastSbOutward.smallDisplay).toBe('3');
    expect(pastSbOutward.bigDisplay).toBe('2');
    expect(pastSbOutward.hybridDisplay).toBe('—');
    expect(pastSbOutward.totalDisplay).toBe('5');

    const postRepackHybrid = parseMovementRow(
      baseEntry({
        type: 'INTERNAL_REPACK', bagType: 'Hybrid', smallBags: 0, bigBags: 0,
        openingBags: 0, receivedBags: 40, deliveredBags: 0, closingBags: 40,
      }),
      'Hybrid',
    );
    expect(postRepackHybrid.smallDisplay).toBe('—');
    expect(postRepackHybrid.bigDisplay).toBe('—');
    expect(postRepackHybrid.hybridDisplay).toBe('40');

    const html = renderGrnStockHtml({
      grnId: 'grn-1', facilityId: 'fac-1', grnNumber: '4203',
      customerId: 'cust-1', customerName: 'Surya', commodityId: 'cmd-1', commodityName: 'Mirchi',
      chamber: 'Ch 2', inwardDate: new Date('2026-04-05T00:00:00Z'),
      totalInwardBags: 20, netDeliveredBags: 5, currentClosingBags: 40, status: 'OPEN',
      entries: [
        baseEntry({ type: 'INWARD', bagType: 'S/B', smallBags: null, bigBags: null, receivedBags: 20, closingBags: 20 }),
        baseEntry({ type: 'PARTIAL_OUTWARD', bagType: 'S/B', smallBags: 3, bigBags: 2, openingBags: 20, receivedBags: 0, deliveredBags: 5, closingBags: 15, gpNumber: 'GP-1' }),
      ],
    }, 'Test Storage', 'Hybrid');
    expect(html).toContain('>N/A<');
    expect(html).toContain('>3<');
    expect(html).toContain('>2<');
  });

  it('formats Hybrid delivery summary as Hybrid rather than 0 Small / N Big', () => {
    const account = { bagType: 'Hybrid', rentType: 'Seasonal', rentAmount: 0 } as RentSummaryDto;
    expect(formatRentRowBagSummary({ totalBags: 15, smallBags: 0, bigBags: 15, account })).toBe('15 bags (Hybrid)');
    expect(formatRentRowBagSummary({
      totalBags: 10, smallBags: 4, bigBags: 6, account: { ...account, bagType: 'S/B' },
    })).toBe('10 bags (4 Small / 6 Big)');
  });

  it('preserves Small-only, Big-only, Small+Big, and Hybrid outward card classification precedence', () => {
    const hybridDel = { totalBags: 35, smallBags: 0, bigBags: 35, bagType: 'Hybrid', bagCategory: 'Hybrid' } as DeliveryChallan;
    const smallOnlyHistorical = { totalBags: 10, smallBags: 10, bigBags: 0, bagType: 'S' } as DeliveryChallan;
    const smallOnlyLegacyNoTag = { totalBags: 10, smallBags: 10, bigBags: 0 } as DeliveryChallan;
    const bigOnlyHistorical = { totalBags: 12, smallBags: 0, bigBags: 12, bagType: 'B' } as DeliveryChallan;
    const sbHistorical = { totalBags: 15, smallBags: 10, bigBags: 5, bagType: 'S/B' } as DeliveryChallan;
    const legacyHybridNoTag = { totalBags: 20, smallBags: 0, bigBags: 20 } as DeliveryChallan;

    expect(formatGatePassBagSummary(hybridDel, 'Hybrid')).toBe('35 (Hybrid)');
    expect(formatGatePassBagSummary(hybridDel, 'Unconfirmed')).toBe('35 (Hybrid)');
    expect(formatGatePassBagSummary(smallOnlyHistorical, 'Hybrid')).toBe('10 (10 Small / 0 Big)');
    expect(formatGatePassBagSummary(smallOnlyLegacyNoTag, 'Hybrid')).toBe('10 (10 Small / 0 Big)');
    expect(formatGatePassBagSummary(bigOnlyHistorical, 'Hybrid')).toBe('12 (0 Small / 12 Big)');
    expect(formatGatePassBagSummary(sbHistorical, 'Hybrid')).toBe('15 (10 Small / 5 Big)');
    expect(formatGatePassBagSummary(legacyHybridNoTag, 'Hybrid')).toBe('20 (Hybrid)');

    const hType = resolveOutwardEffectiveBagType(hybridDel, 'Hybrid');
    expect(categorizeOutwardBags(0, 35, hType)).toBe('Hybrid');
    expect(formatOutwardBagBreakdown(0, 35, hType)).toBe('35 Hybrid bags');

    const sType = resolveOutwardEffectiveBagType(smallOnlyLegacyNoTag, 'Hybrid');
    expect(categorizeOutwardBags(10, 0, sType)).toBe('Small');
    expect(formatOutwardBagBreakdown(10, 0, sType)).toBe('10 Small bags');

    const bType = resolveOutwardEffectiveBagType(bigOnlyHistorical, 'Hybrid');
    expect(categorizeOutwardBags(0, 12, bType)).toBe('Big');
    expect(formatOutwardBagBreakdown(0, 12, bType)).toBe('12 Big bags');

    const sbType = resolveOutwardEffectiveBagType(sbHistorical, 'Hybrid');
    expect(categorizeOutwardBags(10, 5, sbType)).toBe('Small & Big');
    expect(formatOutwardBagBreakdown(10, 5, sbType)).toBe('15 bags (10 S + 5 B)');
  });
});
