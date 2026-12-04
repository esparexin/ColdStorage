import {
  deriveBillingCycle,
  resolveEffectiveGrnRentType,
  resolveSeasonalElapsedPeriods,
  type RentType,
} from '@cold-storage/contracts';

export interface ResolvedReceiptOperationInfo {
  movementType?: string;
  operationDescription?: string;
  traceDetails?: string;
  isHamaliOnly?: boolean;
}

export function resolveReceiptOperationInfo(notes?: string | null, grnNumber?: string): ResolvedReceiptOperationInfo {
  const n = (notes || '').toLowerCase();
  if (n.startsWith('repacking')) {
    return {
      movementType: 'REPACKING',
      operationDescription: notes || 'Repacking',
      traceDetails: `Audit Trace: Op=REPACKING | Lot=${grnNumber || '—'}`,
      isHamaliOnly: true,
    };
  }
  if (n.includes('consignment merge hamali labor') || (n.includes('merge') && n.includes('hamali'))) {
    return {
      movementType: 'MERGE_HAMALI_LABOR',
      operationDescription: notes || 'Consignment Merge Hamali Labor Charges',
      traceDetails: `Audit Trace: Op=MERGE_HAMALI_LABOR | Lot=${grnNumber || '—'}`,
      isHamaliOnly: true,
    };
  }
  if (n.includes('transfer')) {
    return {
      movementType: 'TRANSFER_OWNERSHIP',
      operationDescription: notes || 'Ownership Transfer Settlement',
      traceDetails: `Audit Trace: Op=TRANSFER_OWNERSHIP | Lot=${grnNumber || '—'}`,
    };
  }
  if (n.includes('sorting') || n.includes('repack')) {
    return {
      movementType: 'SORTING_REPACKING',
      operationDescription: notes || 'Sorting & Repacking Settlement',
      traceDetails: `Audit Trace: Op=SORTING_REPACKING | Lot=${grnNumber || '—'}`,
    };
  }
  if (n.includes('merge')) {
    return {
      movementType: 'MERGE',
      operationDescription: notes || 'Merge Settlement',
      traceDetails: `Audit Trace: Op=MERGE | Lot=${grnNumber || '—'}`,
    };
  }
  return {};
}

export function resolveReceiptBillingCycle(
  grnDate: Date,
  rentType: RentType,
  paymentDate: Date,
  deliveryDate?: Date,
): string {
  if (deliveryDate) {
    const effectiveType = resolveEffectiveGrnRentType({
      rentType,
      inwardDate: grnDate,
      asOfDate: deliveryDate,
    });
    if (effectiveType === 'Seasonal') {
      const periods = resolveSeasonalElapsedPeriods(grnDate, deliveryDate);
      if (periods.length > 0) {
        if (periods.length === 1 && periods[0].period === 'SEASON') {
          return 'Season total (Mar–Dec)';
        }
        if (periods.length === 2 && periods[0].period === 'JANUARY' && periods[1].period === 'FEBRUARY') {
          return `(${periods[0].calendarYear}) Jan - Feb`;
        }
        return periods.length === 1
          ? periods[0].label
          : `${periods[0].label} – ${periods[periods.length - 1].label}`;
      }
    }
  }
  return deriveBillingCycle(grnDate, rentType, paymentDate);
}

export function formatReceiptComposition(
  bagType?: string | null,
  grnSmall?: number | null,
  grnBig?: number | null,
  delSmall?: number,
  delBig?: number,
): string | undefined {
  const hasDeliverySplit = (delSmall ?? 0) > 0 || (delBig ?? 0) > 0;
  const s = hasDeliverySplit ? (delSmall ?? 0) : (grnSmall ?? 0);
  const b = hasDeliverySplit ? (delBig ?? 0) : (grnBig ?? 0);
  if (s === 0 && b === 0) return undefined;
  return bagType ? `${bagType} (${s}S / ${b}B)` : `${s}S / ${b}B`;
}
