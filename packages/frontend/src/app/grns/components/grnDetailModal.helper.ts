import { resolveActiveGrnRateType, formatDisplayBagType, parseMergedConsignmentBreakdown, type Grn, type InternalMovementRecord } from '@cold-storage/contracts';
import { getLoanStatusDisplay } from '../../../lib/loanStatusFormat';

export interface MergedDetailItem {
  grnNumber: string;
  bags: number;
  chamber?: string | null;
  storageMark?: string | null;
  partyMark?: string | null;
}

export function cleanRemarks(remarks?: string | null): string {
  return (remarks ?? '')
    .replace(/\[(MERGE RECEIVED|MERGED into|OWNERSHIP TRANSFERRED)[^\]]*\]/gi, '')
    .trim();
}

export function extractMergedDetails(grn: Grn, allGrns: Grn[] = []): MergedDetailItem[] {
  const list: MergedDetailItem[] = [];
  const seenGrnNumbers = new Set<string>();

  // 1. Parse merge records from remarks — this contains the exact bags transferred
  const remarks = grn.remarks ?? '';
  const mergeRx = /\[MERGE RECEIVED on ([^:]+):\s*\+?(\d+)\s*bags from (?:GRN\s+)?([^\s(]+)(?:\s*\(([^)]+)\))?\.\s*Reason:\s*([^\]]+)\]/gi;
  let match: RegExpExecArray | null;
  while ((match = mergeRx.exec(remarks)) !== null) {
    const [, , bagsStr, sourceGrnNum] = match;
    if (!seenGrnNumbers.has(sourceGrnNum)) {
      seenGrnNumbers.add(sourceGrnNum);
      const sourceGrn = allGrns.find((g) => g.grnNumber === sourceGrnNum);
      list.push({
        grnNumber: sourceGrnNum,
        bags: Number(bagsStr) || 0,
        chamber: sourceGrn?.chamber || null,
        storageMark: sourceGrn?.storageMark || sourceGrnNum,
        partyMark: sourceGrn?.partyMark || null,
      });
    }
  }

  // 1b. Also parse multi-source structured remark written by merge-grn.handler:
  // e.g. [MERGE RECEIVED on 2026-10-22: +60 bags (Repacked: 30 S + 30 B = 60 bags)... from GRN 0010 (... Bags: 10 ...); GRN 0012 (... Bags: 12 ...)]
  if (remarks.includes('[MERGE RECEIVED')) {
    const sourceRx = /GRN\s+([A-Za-z0-9-]+)\s*\([^)]*?Bags:\s*(\d+)/gi;
    let sm: RegExpExecArray | null;
    while ((sm = sourceRx.exec(remarks)) !== null) {
      const sourceGrnNum = sm[1];
      const sourceBags = Number(sm[2]) || 0;
      if (!seenGrnNumbers.has(sourceGrnNum)) {
        seenGrnNumbers.add(sourceGrnNum);
        const sourceGrn = allGrns.find((g) => g.grnNumber === sourceGrnNum);
        list.push({
          grnNumber: sourceGrnNum,
          bags: sourceBags,
          chamber: sourceGrn?.chamber || null,
          storageMark: sourceGrn?.storageMark || sourceGrnNum,
          partyMark: sourceGrn?.partyMark || null,
        });
      }
    }
  }

  // 2. Also check allGrns for any merged source lots not captured in remarks
  for (const g of allGrns) {
    if (
      (g.mergedIntoGrnNumber === grn.grnNumber || (g.mergedIntoGrnId && g.mergedIntoGrnId === grn.id)) &&
      !seenGrnNumbers.has(g.grnNumber)
    ) {
      seenGrnNumbers.add(g.grnNumber);
      list.push({
        grnNumber: g.grnNumber,
        bags: g.bags,
        chamber: g.chamber || null,
        storageMark: g.storageMark || g.grnNumber,
        partyMark: g.partyMark || null,
      });
    }
  }

  return list;
}

export function getLoanBadgeInfo(grn: Grn, hasMerged: boolean): {
  isBonded: boolean;
  variant: 'danger' | 'success' | 'neutral';
  text: string;
  bondNumberDisplay: string;
} {
  const isBonded = Boolean(grn.isBondForLoan || (grn.loanStatus && grn.loanStatus !== 'NONE'));
  const statusDisplay = getLoanStatusDisplay(isBonded ? grn.loanStatus : 'NONE');

  const bondNumberDisplay = hasMerged
    ? grn.grnNumber
    : isBonded
      ? (grn.bondNumber || grn.grnNumber)
      : 'None';

  return {
    isBonded,
    variant: statusDisplay.variant,
    text: statusDisplay.label,
    bondNumberDisplay,
  };
}

export function deriveMergedAttributes(
  grn: Grn,
  mergedDetails: MergedDetailItem[],
): {
  mergedChambers: string[];
  mergedStorageMarks: string[];
  mergedPartyMarks: string[];
  bagsBreakdown: string | null;
} {
  const chamberSet = new Set<string>();
  const storageMarkSet = new Set<string>();
  const partyMarkSet = new Set<string>();

  for (const m of mergedDetails) {
    if (m.chamber && m.chamber !== grn.chamber) {
      chamberSet.add(m.chamber);
    }
    const mark = m.storageMark || m.grnNumber;
    if (mark && mark !== grn.grnNumber) {
      storageMarkSet.add(mark);
    }
    if (m.partyMark && m.partyMark !== grn.partyMark) {
      partyMarkSet.add(m.partyMark);
    }
  }

  // Conforms strictly to @cold-storage/contracts SSOT:
  // When a lot underwent repacking with variance during merge, the resulting stock
  // was transformed and cannot be naively represented as a simple additive (A + B) sum.
  const breakdown = parseMergedConsignmentBreakdown(grn.remarks, grn.bags, grn.customerName || '');
  const hasRepackVariance = Boolean(
    breakdown?.repackVariance != null && breakdown.repackVariance !== 0,
  );

  const totalMergedBags = mergedDetails.reduce((sum, m) => sum + (m.bags || 0), 0);
  const activeInitialBags = Math.max(0, grn.bags - totalMergedBags);
  const bagsBreakdown =
    hasRepackVariance ||
    mergedDetails.length === 0 ||
    totalMergedBags === 0 ||
    totalMergedBags >= grn.bags
      ? null
      : `${activeInitialBags.toLocaleString('en-IN')} + ${totalMergedBags.toLocaleString('en-IN')}`;

  return {
    mergedChambers: Array.from(chamberSet),
    mergedStorageMarks: Array.from(storageMarkSet),
    mergedPartyMarks: Array.from(partyMarkSet),
    bagsBreakdown,
  };
}

/**
 * Resolves verified bag type display for GRN detail modal, resolving from
 * authoritative movement history or destination lot for merged stock.
 */
export function resolveDetailDisplayBagType(
  grn: Grn,
  destinationGrn: Grn | null,
  movements?: InternalMovementRecord[] | null,
): string {
  const raw = formatDisplayBagType(grn);
  if (raw !== 'N/A' && raw !== 'Unconfirmed') return raw;
  if (movements && movements.length > 0) {
    const type = movements[0].resultingBagType ?? movements[0].sourceBagType;
    if (type) {
      const formatted = formatDisplayBagType({ bagType: type, isCompositionVerified: true });
      if (formatted !== 'N/A') return formatted;
    }
  }
  if (destinationGrn) {
    const destType = formatDisplayBagType(destinationGrn);
    if (destType !== 'N/A' && destType !== 'Unconfirmed') return destType;
  }
  return raw;
}

export function formatDetailLongDate(value: Date | string): string {
  return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
}

export function formatDetailShortDate(value: Date | string): string {
  return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function findMergedDestinationGrn(grn: Grn, allGrns: Grn[]): Grn | null {
  if (!grn.mergedIntoGrnNumber && !grn.mergedIntoGrnId) return null;
  return allGrns.find(
    (g) => g.grnNumber === grn.mergedIntoGrnNumber || (grn.mergedIntoGrnId && g.id === grn.mergedIntoGrnId),
  ) ?? null;
}

export function formatRentStructureDisplay(grn: Grn): string {
  const activeType = resolveActiveGrnRateType({ rentType: grn.rentType, inwardDate: grn.date });
  if (grn.status !== 'CLOSED' && grn.rentType === 'Seasonal' && activeType === 'Monthly') return activeType;
  const monthsNote = grn.rentType === 'Monthly' && grn.rentMonths
    ? ` (${grn.rentMonths} Months, info only)`
    : '';
  const amountText = grn.rentType === 'Monthly' && (grn.rentAmount == null || grn.rentAmount === 0)
    ? 'Dynamic (Cycle Billing)'
    : `₹${(grn.rentAmount ?? 0).toLocaleString('en-IN')}`;
  return `${grn.rentType}${monthsNote} — ${amountText}`;
}

export function formatAgreedRatesDisplay(grn: Grn): string | null {
  if (grn.smallBagPrice == null && grn.bigBagPrice == null && (grn.bagPrice == null || grn.bagPrice <= 0)) {
    return null;
  }
  if (grn.smallBagPrice != null || grn.bigBagPrice != null) {
    return [
      grn.smallBagPrice != null ? `Small: ₹${grn.smallBagPrice.toFixed(2)}` : null,
      grn.bigBagPrice != null ? `Big: ₹${grn.bigBagPrice.toFixed(2)}` : null,
    ]
      .filter(Boolean)
      .join(' • ');
  }
  return `₹${(grn.bagPrice ?? 0).toFixed(2)} / bag`;
}
