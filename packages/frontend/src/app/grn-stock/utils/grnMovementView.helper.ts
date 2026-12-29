import { isHybridBagCategory, type GrnMovementEntry } from '@cold-storage/contracts';

export interface ParsedMovementRow {
  typeLabel: string;
  badgeType: 'inward' | 'mergeIn' | 'mergeOut' | 'transfer' | 'outward';
  refNumber: string;
  notes: string;
  smallDisplay: string;
  bigDisplay: string;
  hybridDisplay: string;
  totalDisplay: string;
  isReceived: boolean;
}

export function parseMovementRow(
  entry: GrnMovementEntry,
  grnBagType?: string | null,
): ParsedMovementRow {
  let typeLabel: ParsedMovementRow['typeLabel'];
  let badgeType: ParsedMovementRow['badgeType'];
  let totalDisplay: string;
  let isReceived = false;
  let refNumber = entry.gpNumber || (entry.challanNumber ? entry.challanNumber : '—');
  let notes = entry.remarks || '—';

  switch (entry.type) {
    case 'INWARD':
      typeLabel = 'INWARD';
      badgeType = 'inward';
      totalDisplay = entry.closingBags.toLocaleString('en-IN');
      isReceived = true;
      notes = entry.remarks && !entry.remarks.startsWith('[') ? entry.remarks : 'Genesis Inward';
      break;

    case 'MERGE_IN':
    case 'INTERNAL_MERGE_IN': {
      typeLabel = 'MERGE_INTO_IN';
      badgeType = 'mergeIn';
      totalDisplay = (entry.receivedBags ?? entry.closingBags).toLocaleString('en-IN');
      isReceived = true;
      const match = entry.remarks?.match(/^Merged from GRNs?\s*([^:]+)(?::\s*(.*))?$/);
      if (match) {
        refNumber = `From GRN ${match[1].trim()}`;
        notes = match[2]?.trim() || '—';
      }
      break;
    }

    case 'MERGE_OUT':
    case 'INTERNAL_MERGE_OUT': {
      typeLabel = 'MERGE_INTO_OUT';
      badgeType = 'mergeOut';
      totalDisplay = entry.deliveredBags.toLocaleString('en-IN');
      const match = entry.remarks?.match(/^Merged into GRN\s*([^:]+)(?::\s*(.*))?$/);
      if (match) {
        refNumber = `To GRN ${match[1].trim()}`;
        notes = match[2]?.trim() || '—';
      }
      break;
    }

    case 'TRANSFER_OWNERSHIP':
    case 'OWNERSHIP_TRANSFER': {
      const isPureMetadata = Boolean(entry.remarks?.startsWith('Ownership transferred:')) && entry.smallBags == null && entry.bigBags == null;
      const isTransferIn = !isPureMetadata && (entry.receivedBags ?? 0) > 0;
      const isTransferOut = !isPureMetadata && entry.deliveredBags > 0;
      typeLabel = isTransferIn ? 'TRANSFER_IN' : isTransferOut ? 'TRANSFER_OUT' : 'TRANSFER';
      badgeType = isTransferIn ? 'mergeIn' : isTransferOut ? 'mergeOut' : 'transfer';
      totalDisplay = isTransferIn
        ? (entry.receivedBags ?? 0).toLocaleString('en-IN')
        : isTransferOut
          ? entry.deliveredBags.toLocaleString('en-IN')
          : '—';
      isReceived = isTransferIn;
      const match = entry.remarks?.match(/^Ownership transferred:\s*([^:]+)(?::\s*(.*))?$/);
      if (match) {
        refNumber = match[1].trim();
        notes = match[2]?.trim() || '—';
      } else {
        refNumber = isTransferIn ? 'Transfer In' : isTransferOut ? 'Transfer Out' : 'Ownership Transfer';
        notes = entry.remarks || 'Ownership transfer';
      }
      break;
    }

    case 'INTERNAL_SORTING':
    case 'INTERNAL_REPACK': {
      const isRepackIn = (entry.receivedBags ?? 0) > 0;
      typeLabel = isRepackIn ? 'SORT_IN' : 'SORT_OUT';
      badgeType = isRepackIn ? 'mergeIn' : 'mergeOut';
      totalDisplay = (isRepackIn ? (entry.receivedBags ?? 0) : entry.deliveredBags).toLocaleString('en-IN');
      isReceived = isRepackIn;
      refNumber = 'Internal Sorting';
      notes = entry.remarks || 'Stock sorting/repacking adjustment';
      break;
    }

    case 'OUTWARD':
    case 'PARTIAL_OUTWARD':
    case 'FINAL_OUTWARD':
    default:
      typeLabel = 'OUTWARD';
      badgeType = 'outward';
      totalDisplay = entry.deliveredBags.toLocaleString('en-IN');
      break;
  }

  const isPureMetadataTransfer =
    entry.type === 'OWNERSHIP_TRANSFER' &&
    entry.smallBags == null &&
    entry.bigBags == null;

  const hasExplicitNonHybridEntryType =
    Boolean(entry.bagType) && !isHybridBagCategory(entry.bagType);
  const hasConfirmedSplitEntry = (entry.smallBags ?? 0) > 0 || (entry.bigBags ?? 0) > 0;

  const isHybrid =
    isHybridBagCategory(entry.bagType) ||
    (!hasExplicitNonHybridEntryType &&
      !hasConfirmedSplitEntry &&
      (isHybridBagCategory(grnBagType) ||
        entry.remarks?.toLowerCase().includes('hybrid') === true ||
        (entry.smallBags == null &&
          entry.bigBags == null &&
          (entry.receivedBags ?? entry.deliveredBags ?? entry.closingBags ?? 0) > 0 &&
          grnBagType !== 'S' &&
          grnBagType !== 'B' &&
          grnBagType !== 'S/B' &&
          grnBagType !== 'S+B' &&
          grnBagType !== undefined &&
          grnBagType !== null &&
          grnBagType !== 'N/A' &&
          grnBagType !== 'Unconfirmed')));

  const isConfirmedSingleSmallInward =
    grnBagType === 'S' || grnBagType === 'Small' || entry.bagType === 'S' || entry.bagType === 'Small';

  const isConfirmedSingleBigInward =
    grnBagType === 'B' || grnBagType === 'Big' || entry.bagType === 'B' || entry.bagType === 'Big';

  const isConfirmedSplitInward =
    entry.smallBags != null &&
    entry.bigBags != null &&
    entry.smallBags > 0 &&
    entry.bigBags > 0;

  const isUnclassifiedInward =
    !isHybrid &&
    entry.type === 'INWARD' &&
    !isConfirmedSingleSmallInward &&
    !isConfirmedSingleBigInward &&
    !isConfirmedSplitInward;

  const isBagTypeNotDefined =
    !isHybrid &&
    !isPureMetadataTransfer &&
    (isUnclassifiedInward ||
      entry.bagType === 'N/A' ||
      entry.bagType === 'Unconfirmed' ||
      entry.bagType === 'undefined' ||
      (entry.bagType == null &&
        entry.smallBags == null &&
        entry.bigBags == null &&
        (entry.receivedBags ?? entry.deliveredBags ?? entry.closingBags ?? 0) > 0));

  const smallDisplay =
    isPureMetadataTransfer || isHybrid
      ? '—'
      : isBagTypeNotDefined
        ? 'N/A'
        : entry.smallBags != null
          ? entry.smallBags.toLocaleString('en-IN')
          : '—';

  const bigDisplay =
    isPureMetadataTransfer || isHybrid
      ? '—'
      : isBagTypeNotDefined
        ? 'N/A'
        : entry.bigBags != null
          ? entry.bigBags.toLocaleString('en-IN')
          : '—';

  const hybridDisplay =
    isPureMetadataTransfer
      ? '—'
      : isHybrid
        ? totalDisplay
        : isBagTypeNotDefined
          ? 'N/A'
          : '—';

  return {
    typeLabel,
    badgeType,
    refNumber,
    notes,
    smallDisplay,
    bigDisplay,
    hybridDisplay,
    totalDisplay,
    isReceived,
  };
}
