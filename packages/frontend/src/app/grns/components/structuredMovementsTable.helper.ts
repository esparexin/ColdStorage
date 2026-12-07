/**
 * structuredMovementsTable.helper — Maps structured InternalMovementRecord
 * entries into MergeTableRow items for UI rendering in GrnMergedDetailsTable.
 */

import { isHybridBagCategory, type Grn, type InternalMovementRecord } from '@cold-storage/contracts';
import type { MergeTableRow } from './internalMovementNotes.helper';

export function resolveSourceMergedOutDetails(
  currentGrn: Pick<Grn, 'bags' | 'netDeliveredBags' | 'smallBags' | 'bigBags' | 'bagType' | 'remarks'>,
  fallbackBagType?: string | null,
): { totalBagsText: string; sbDetail: string } {
  const remarks = currentGrn.remarks ?? '';
  const clearedMatch = remarks.match(/\[MERGED into [^\]]*?:\s*(\d+)\s+bags\s+cleared/i);
  const netBags = currentGrn.bags - (currentGrn.netDeliveredBags ?? 0);
  const sourceTotal = clearedMatch
    ? Number(clearedMatch[1])
    : (netBags > 0 ? netBags : currentGrn.bags);

  const hybridMatch = remarks.match(/cleared\s*\((?:Confirmed\s+)?Hybrid(?:\s*-\s*(\d+))?\)/i);
  const sbMatch = remarks.match(
    /cleared\s*\((?:Small\s*[-:]\s*(\d+)[,\s]*Big\s*[-:]\s*(\d+)|S:\s*(\d+)\s*•\s*B:\s*(\d+))(?:,\s*BagType:\s*([^)]+))?\)/i,
  );
  const bagType = sbMatch?.[5]?.trim() || currentGrn.bagType || fallbackBagType || 'S/B';
  const isSourceHybrid = Boolean(hybridMatch) || bagType === 'Hybrid' || isHybridBagCategory(bagType);

  let sbDetail = 'Hybrid';
  if (!isSourceHybrid) {
    if (sbMatch) {
      const sVal = sbMatch[1] ?? sbMatch[3];
      const bVal = sbMatch[2] ?? sbMatch[4];
      sbDetail = `S: ${Number(sVal).toLocaleString('en-IN')} • B: ${Number(bVal).toLocaleString('en-IN')} (${bagType})`;
    } else {
      const s = currentGrn.smallBags != null ? currentGrn.smallBags.toLocaleString('en-IN') : 'N/A';
      const b = currentGrn.bigBags != null ? currentGrn.bigBags.toLocaleString('en-IN') : sourceTotal.toLocaleString('en-IN');
      sbDetail = `S: ${s} • B: ${b} (${bagType})`;
    }
  }

  return { totalBagsText: `${sourceTotal.toLocaleString('en-IN')} bags`, sbDetail };
}

export function mapStructuredMovementsToTableRows(
  movements: InternalMovementRecord[],
  currentGrn: Grn,
  allGrns: Grn[] = [],
): MergeTableRow[] {
  return movements.map((rec) => {
    const dateStr = rec.movementDate ? new Date(rec.movementDate).toISOString().slice(0, 10) : 'N/A';
    const effectiveBagType = rec.resultingBagType ?? rec.sourceBagType ?? currentGrn.bagType ?? 'S/B';
    const isHybrid =
      isHybridBagCategory(effectiveBagType) ||
      effectiveBagType === 'Hybrid';
    const hamaliSuffix =
      rec.hamaliCharge && rec.hamaliCharge > 0
        ? ` • Hamali: ₹${rec.hamaliCharge}${rec.hamaliRate ? ` (@₹${rec.hamaliRate}/bag)` : ''}`
        : '';
    const serviceSuffix =
      typeof rec.totalServiceCharge === 'number' && rec.totalServiceCharge > 0
        ? ` • Service: ₹${rec.totalServiceCharge}`
        : '';
    const baseSb = isHybrid
      ? 'Hybrid'
      : rec.smallBagsMoved > 0 || rec.bigBagsMoved > 0
      ? `S: ${rec.smallBagsMoved.toLocaleString('en-IN')} • B: ${rec.bigBagsMoved.toLocaleString('en-IN')} (${effectiveBagType})`
      : `${rec.totalBagsMoved.toLocaleString('en-IN')} bags (${effectiveBagType})`;
    const sbDetail = `${baseSb}${hamaliSuffix}${serviceSuffix}`;

    if (rec.movementType === 'MERGE') {
      const isTarget = rec.targetGrnId === currentGrn.id;
      if (isTarget) {
        const sourceLabel = rec.sourceGrnNumbers?.length ? rec.sourceGrnNumbers.join(', ') : 'Source Lots';
        const firstSourceGrn = rec.sourceGrnNumbers?.[0]
          ? allGrns.find((g) => g.grnNumber === rec.sourceGrnNumbers[0])
          : undefined;
        return {
          id: rec.id,
          badgeLabel: '📥 Merge In',
          badgeVariant: 'success',
          date: dateStr,
          grnLabel: rec.mergeInvoiceNumber ? `#${rec.mergeInvoiceNumber}` : `From: ${sourceLabel}`,
          refSub: rec.mergeInvoiceNumber ? `From: ${sourceLabel}` : 'Inward Merge',
          partyName: firstSourceGrn?.customerName || currentGrn.customerName || 'N/A',
          partyMark: currentGrn.partyMark ? `PM: ${currentGrn.partyMark}` : 'PM: N/A',
          commodity: currentGrn.commodityName || 'N/A',
          chamber: currentGrn.chamber ? `Chamber: ${currentGrn.chamber}` : 'Chamber: N/A',
          storageMark: currentGrn.storageMark ? `SM: ${currentGrn.storageMark}` : `SM: ${currentGrn.grnNumber}`,
          totalBags: `+${rec.totalBagsMoved.toLocaleString('en-IN')} bags`,
          sbDetail,
          reason: rec.remarks?.trim() || 'Consolidation Merge',
        };
      } else {
        const sourceDetails = resolveSourceMergedOutDetails(currentGrn, rec.sourceBagType);
        return {
          id: rec.id,
          badgeLabel: '📤 Merged Out',
          badgeVariant: 'neutral',
          date: dateStr,
          grnLabel: rec.mergeInvoiceNumber ? `#${rec.mergeInvoiceNumber}` : `Into: ${rec.targetGrnNumber || 'Target Lot'}`,
          refSub: rec.mergeInvoiceNumber ? `Into: ${rec.targetGrnNumber || 'Target Lot'}` : 'Target Lot',
          partyName: currentGrn.customerName || 'N/A',
          partyMark: currentGrn.partyMark ? `PM: ${currentGrn.partyMark}` : 'PM: N/A',
          commodity: currentGrn.commodityName || 'N/A',
          chamber: currentGrn.chamber ? `Chamber: ${currentGrn.chamber}` : 'Chamber: N/A',
          storageMark: currentGrn.storageMark ? `SM: ${currentGrn.storageMark}` : `SM: ${currentGrn.grnNumber}`,
          totalBags: sourceDetails.totalBagsText,
          sbDetail: sourceDetails.sbDetail,
          reason: rec.remarks?.trim() || 'Merged into surviving target lot',
        };
      }
    }

    if (rec.movementType === 'REPACK') {
      const varianceStr =
        typeof rec.repackVariance === 'number' && rec.repackVariance !== 0
          ? ` (Variance: ${rec.repackVariance > 0 ? `+${rec.repackVariance}` : rec.repackVariance} bags)`
          : '';
      return {
        id: rec.id,
        badgeLabel: '🔄 Repack',
        badgeVariant: 'neutral',
        date: dateStr,
        grnLabel: rec.sortingInvoiceNumber ? `#${rec.sortingInvoiceNumber}` : currentGrn.grnNumber,
        refSub: rec.sortingInvoiceNumber ? (rec.grnNumber || currentGrn.grnNumber) : 'Sorting & Repacking',
        partyName: currentGrn.customerName || 'N/A',
        partyMark: currentGrn.partyMark ? `PM: ${currentGrn.partyMark}` : 'PM: N/A',
        commodity: currentGrn.commodityName || 'N/A',
        chamber: currentGrn.chamber ? `Chamber: ${currentGrn.chamber}` : 'Chamber: N/A',
        storageMark: currentGrn.storageMark ? `SM: ${currentGrn.storageMark}` : `SM: ${currentGrn.grnNumber}`,
        totalBags: `${rec.totalBagsMoved.toLocaleString('en-IN')} bags${varianceStr}`,
        sbDetail,
        reason: rec.remarks?.trim() || 'Sorted & Repacked Lot',
      };
    }

    return {
      id: rec.id,
      badgeLabel: '👤 Transfer',
      badgeVariant: 'warning',
      date: dateStr,
      grnLabel: rec.transferInvoiceNumber ? `#${rec.transferInvoiceNumber}` : (rec.grnNumber || currentGrn.grnNumber),
      refSub: rec.transferInvoiceNumber ? (rec.grnNumber || currentGrn.grnNumber) : 'Ownership Change',
      partyName: `${rec.fromCustomerName || 'Previous Owner'} → ${rec.toCustomerName || 'New Owner'}`,
      partyMark: currentGrn.partyMark ? `PM: ${currentGrn.partyMark}` : 'PM: N/A',
      commodity: currentGrn.commodityName || 'N/A',
      chamber: currentGrn.chamber ? `Chamber: ${currentGrn.chamber}` : 'Chamber: N/A',
      storageMark: currentGrn.storageMark ? `SM: ${currentGrn.storageMark}` : `SM: ${currentGrn.grnNumber}`,
      totalBags: `${(rec.totalBagsMoved || currentGrn.bags).toLocaleString('en-IN')} bags`,
      sbDetail,
      reason: rec.remarks?.trim() || 'Ownership Transfer',
    };
  });
}
