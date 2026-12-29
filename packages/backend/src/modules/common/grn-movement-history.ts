import {
  resolveStoredCompositionVerified, sumLedgerBuckets,
  type GrnMovementEntry, type GrnMovementHistory,
} from '@cold-storage/contracts';
import { DeliveryChallanModel, type DeliveryChallanDoc } from '../../database/models/delivery-challan.model.js';
import { GrnModel, type GrnDoc } from '../../database/models/grn.model.js';
import { InternalMovementModel, type InternalMovementDoc } from '../../database/models/internal-movement.model.js';
import { InventoryTransactionModel, type InventoryTransactionDoc } from '../../database/models/inventory-transaction.model.js';

const isUnclassifiedTx = (t?: InventoryTransactionDoc | null): boolean =>
  Boolean(t && (t.unclassifiedQuantity ?? 0) > 0 && t.smallQuantity === 0 && t.bigQuantity === 0);
const transferNotes = (isTransfer: boolean, mov: InternalMovementDoc | undefined, notes?: string | null) =>
  isTransfer && mov?.movementType === 'TRANSFER_OWNERSHIP' ? `Ownership transferred: ${mov.fromCustomerName} → ${mov.toCustomerName}: ${notes || ''}` : notes;

function stripGrnSuffix(refId: string, grnId: string): string {
  const suffix = `-${grnId}`;
  return refId.endsWith(suffix) ? refId.slice(0, -suffix.length) : refId;
}

export function buildGrnMovementHistory(
  grn: GrnDoc,
  txs: InventoryTransactionDoc[],
  ownershipMovements: InternalMovementDoc[],
  challanMap: Map<string, DeliveryChallanDoc>,
  movRefMap: Map<string, InternalMovementDoc>,
): GrnMovementHistory {
  const getMovId = (refId: string) => stripGrnSuffix(refId, grn.id);

  const genesisTx = txs.find((t) => t.referenceType === 'PUT_AWAY' && t.referenceId === grn.id);
  const subsequentTxs = txs.filter((t) => t !== genesisTx);
  const genesisBagType = genesisTx?.bagType ?? grn.bagType;
  const isGenesisVerified = !isUnclassifiedTx(genesisTx) && resolveStoredCompositionVerified({
    isCompositionVerified: grn.isCompositionVerified, bagType: genesisBagType, bags: grn.bags, smallBags: grn.smallBags, bigBags: grn.bigBags,
  });

  const initialTotal = genesisTx ? sumLedgerBuckets(genesisTx) : grn.bags;
  const initialSmall = isGenesisVerified
    ? (genesisBagType === 'S' ? initialTotal : genesisBagType === 'B' ? 0 : (genesisTx ? genesisTx.smallQuantity : grn.smallBags))
    : null;
  const initialBig = isGenesisVerified
    ? (genesisBagType === 'B' ? initialTotal : genesisBagType === 'S' ? 0 : (genesisTx ? genesisTx.bigQuantity : grn.bigBags))
    : null;

  let runningBalance = initialTotal;
  let runningSmall: number | null = initialSmall;
  let runningBig: number | null = initialBig;
  let netDelivered = 0;

  const entries: GrnMovementEntry[] = [
    {
      date: grn.date, grnId: grn.id, grnNumber: grn.grnNumber, type: 'INWARD',
      openingBags: 0, receivedBags: initialTotal, deliveredBags: 0, closingBags: initialTotal,
      smallBags: initialSmall, bigBags: initialBig, remainingSmallBags: initialSmall, remainingBigBags: initialBig, bagType: genesisBagType ?? null,
      marks: grn.partyMark || grn.storageMark || grn.marks || null, gpNumber: grn.gpNumber ?? null, vehicleNumber: grn.vehicleNumber ?? null, remarks: grn.remarks ?? null, performedBy: grn.createdBy,
    },
  ];

  type TimelineItem =
    | { kind: 'TX'; tx: (typeof txs)[0] }
    | { kind: 'OWNERSHIP'; movement: (typeof ownershipMovements)[0] };

  const referencedMovIdSet = new Set(txs.map((t) => getMovId(t.referenceId)));
  const unrepresentedOwnershipMovements = ownershipMovements.filter((m) => !referencedMovIdSet.has(m.id));
  const timeline: TimelineItem[] = [
    ...subsequentTxs.map((tx) => ({ kind: 'TX' as const, tx })),
    ...unrepresentedOwnershipMovements.map((movement) => ({ kind: 'OWNERSHIP' as const, movement })),
  ];

  const getEventTime = (item: TimelineItem): number => {
    if (item.kind === 'OWNERSHIP') return new Date(item.movement.movementDate ?? item.movement.createdAt).getTime();
    const t = item.tx;
    if (t.referenceType === 'DELIVERY') {
      const c = challanMap.get(t.referenceId);
      if (c?.date) return new Date(c.date).getTime();
    }
    const m = movRefMap.get(t.referenceId) ?? movRefMap.get(getMovId(t.referenceId));
    return m?.movementDate ? new Date(m.movementDate).getTime() : new Date(t.createdAt).getTime();
  };

  const isInternalAdjustmentOut = (t: (typeof txs)[0]) =>
    t.transactionType === 'OUTWARD_DELIVERY' && !challanMap.has(t.referenceId) &&
    (/(repack|ownership transfer|merged into|sorting verification)/i.test(t.notes || '') ||
      ['REPACK', 'TRANSFER_OWNERSHIP', 'MERGE'].includes(movRefMap.get(getMovId(t.referenceId))?.movementType || ''));

  const getOpTime = (item: TimelineItem): number => {
    if (item.kind === 'OWNERSHIP') return new Date(item.movement.createdAt ?? item.movement.movementDate).getTime();
    const t = item.tx;
    const m = movRefMap.get(t.referenceId) ?? movRefMap.get(getMovId(t.referenceId));
    if (m?.createdAt) return new Date(m.createdAt).getTime();
    const ref = challanMap.get(t.referenceId);
    if (ref?.createdAt) return new Date(ref.createdAt).getTime();
    const d = new Date(t.createdAt).getTime();
    return d % 86400000 !== 0 ? d : (t as { _id?: { getTimestamp?: () => Date } })._id?.getTimestamp?.()?.getTime() ?? d;
  };

  timeline.sort((a, b) => {
    const dayA = new Date(getEventTime(a)).toISOString().slice(0, 10);
    const dayB = new Date(getEventTime(b)).toISOString().slice(0, 10);
    const dayDiff = dayA.localeCompare(dayB);
    if (dayDiff !== 0) return dayDiff;
    const opDiff = getOpTime(a) - getOpTime(b);
    if (opDiff !== 0) return opDiff;
    const prio = (i: TimelineItem) =>
      i.kind === 'OWNERSHIP' ? 2 : isInternalAdjustmentOut(i.tx) ? 0 : i.tx.transactionType === 'INWARD_PUTAWAY' ? 1 : 3;
    return prio(a) - prio(b);
  });

  for (const item of timeline) {
    if (item.kind === 'OWNERSHIP') {
      const m = item.movement;
      entries.push({
        date: m.movementDate, grnId: grn.id, grnNumber: grn.grnNumber, type: 'OWNERSHIP_TRANSFER',
        openingBags: runningBalance, receivedBags: 0, deliveredBags: 0, closingBags: runningBalance,
        remainingSmallBags: runningSmall, remainingBigBags: runningBig,
        remarks: `Ownership transferred: ${m.fromCustomerName} → ${m.toCustomerName}: ${m.remarks || ''}`, performedBy: m.performedBy,
      });
      continue;
    }

    const t = item.tx;
    const deltaTotal = sumLedgerBuckets(t);
    const opening = runningBalance;

    const unclassTx = isUnclassifiedTx(t);
    if (t.transactionType === 'INWARD_PUTAWAY') {
      runningBalance += deltaTotal;
      const mov = movRefMap.get(t.referenceId) ?? movRefMap.get(getMovId(t.referenceId));
      const isMergeIn = mov?.movementType === 'MERGE' || Boolean(t.notes?.startsWith('Merged'));
      const isTransferIn = mov?.movementType === 'TRANSFER_OWNERSHIP' ||
        (!challanMap.has(t.referenceId) && Boolean(t.notes?.toLowerCase().includes('ownership transfer')));
      const isRepack = !isMergeIn && !isTransferIn &&
        (mov?.movementType === 'REPACK' || (!challanMap.has(t.referenceId) && Boolean(t.notes?.toLowerCase().match(/repack|sorting verification/))));
      if (unclassTx) { runningSmall = null; runningBig = null; }
      else if (isRepack || isTransferIn) { runningSmall = t.smallQuantity; runningBig = t.bigQuantity; }
      else if (runningSmall != null && runningBig != null) { runningSmall += t.smallQuantity; runningBig += t.bigQuantity; }
      entries.push({
        date: mov?.movementDate ?? t.createdAt, grnId: grn.id, grnNumber: grn.grnNumber,
        type: isRepack ? 'INTERNAL_REPACK' : isTransferIn ? 'OWNERSHIP_TRANSFER' : 'INTERNAL_MERGE_IN',
        openingBags: opening, receivedBags: deltaTotal, deliveredBags: 0, closingBags: runningBalance,
        smallBags: unclassTx ? null : t.smallQuantity, bigBags: unclassTx ? null : t.bigQuantity,
        remainingSmallBags: runningSmall, remainingBigBags: runningBig, bagType: t.bagType ?? null,
        remarks: transferNotes(isTransferIn, mov, t.notes), performedBy: mov?.performedBy ?? t.createdBy,
      });
    } else if (t.transactionType === 'OUTWARD_DELIVERY') {
      const mov = movRefMap.get(getMovId(t.referenceId));
      const isMergeOut = !challanMap.has(t.referenceId) &&
        (mov?.movementType === 'MERGE' || Boolean(t.notes?.toLowerCase().startsWith('merged into')));
      const isTransferOut = !isMergeOut && (mov?.movementType === 'TRANSFER_OWNERSHIP' ||
        (!challanMap.has(t.referenceId) && Boolean(t.notes?.toLowerCase().includes('ownership transfer'))));
      const isRepack = !isMergeOut && !isTransferOut && !challanMap.has(t.referenceId) &&
        (mov?.movementType === 'REPACK' || Boolean(t.notes?.toLowerCase().match(/repack|sorting verification/)));
      const closing = Math.max(0, runningBalance - deltaTotal);
      let closingSmall: number | null = null;
      let closingBig: number | null = null;
      if (closing === 0) {
        closingSmall = closingBig = runningSmall = runningBig = 0;
      } else if (runningSmall != null && runningBig != null) {
        closingSmall = runningSmall = Math.max(0, runningSmall - t.smallQuantity);
        closingBig = runningBig = Math.max(0, runningBig - t.bigQuantity);
      }
      runningBalance = closing;
      if (!isRepack && !isMergeOut && !isTransferOut) netDelivered += deltaTotal;

      if (isMergeOut || isRepack || isTransferOut) {
        entries.push({
          date: mov?.movementDate ?? t.createdAt, grnId: grn.id, grnNumber: grn.grnNumber,
          type: isMergeOut ? 'INTERNAL_MERGE_OUT' : isRepack ? 'INTERNAL_REPACK' : 'OWNERSHIP_TRANSFER',
          openingBags: opening, receivedBags: 0, deliveredBags: deltaTotal, closingBags: closing,
          smallBags: unclassTx ? null : t.smallQuantity, bigBags: unclassTx ? null : t.bigQuantity,
          remainingSmallBags: closingSmall, remainingBigBags: closingBig, bagType: t.bagType ?? null,
          remarks: transferNotes(isTransferOut, mov, t.notes), performedBy: mov?.performedBy ?? t.createdBy,
        });
      } else {
        const challan = challanMap.get(t.referenceId);
        const deliveryBagType = (challan?.bagCategory === 'Hybrid' || challan?.bagType === 'Hybrid' || t.bagType === 'Hybrid') ? 'Hybrid' : (challan?.bagType ?? t.bagType ?? null);
        const challanSplit = challan && deliveryBagType !== 'Hybrid' && challan.smallBags + challan.bigBags === deltaTotal ? challan : null;
        entries.push({
          date: challan?.date ?? t.createdAt, grnId: grn.id, grnNumber: grn.grnNumber,
          type: challan?.status === 'ISSUED' && closing === 0 ? 'FINAL_OUTWARD' : 'PARTIAL_OUTWARD',
          openingBags: opening, receivedBags: 0, deliveredBags: deltaTotal, closingBags: closing,
          smallBags: challanSplit ? challanSplit.smallBags : t.smallQuantity, bigBags: challanSplit ? challanSplit.bigBags : t.bigQuantity, remainingSmallBags: closingSmall, remainingBigBags: closingBig, bagType: deliveryBagType,
          challanNumber: challan?.challanNumber ?? null, deliveryId: challan?.id ?? t.referenceId,
          marks: challan?.marks ?? grn.partyMark ?? grn.storageMark ?? grn.marks ?? null, gpNumber: challan?.gpNumber ?? grn.gpNumber ?? null, vehicleNumber: challan?.vehicleNumber ?? null,
          driverName: challan?.driverName ?? null, remarks: challan?.remarks ?? t.notes ?? null, performedBy: challan?.issuedBy ?? t.createdBy,
        });
      }
    }
  }

  return {
    grnId: grn.id, facilityId: grn.facilityId, grnNumber: grn.grnNumber, customerId: grn.customerId, customerName: grn.customerName,
    commodityId: grn.commodityId, commodityName: grn.commodityName, chamber: grn.chamber, inwardDate: grn.date, totalInwardBags: initialTotal,
    originalSmallBags: isGenesisVerified ? (initialSmall ?? undefined) : undefined, originalBigBags: isGenesisVerified ? (initialBig ?? undefined) : undefined,
    netDeliveredBags: Math.max(0, netDelivered), currentClosingBags: runningBalance,
    currentClosingSmallBags: runningSmall != null ? runningSmall : (runningBalance === 0 ? 0 : undefined),
    currentClosingBigBags: runningBig != null ? runningBig : (runningBalance === 0 ? 0 : undefined),
    status: grn.status, bondNumber: grn.bondNumber ?? null, isBondForLoan: grn.isBondForLoan ?? false,
    loanStatus: grn.loanStatus ?? 'NONE', isLoanHoldActive: grn.loanStatus === 'TAKEN',
    loanBankName: grn.loanBankName ?? null, loanReferenceNumber: grn.loanReferenceNumber ?? null, entries,
  };
}

/** Batch-builds movement histories for multiple GRNs using constant-count queries. */
export async function getGrnMovementHistoriesBatch(
  facilityId: string,
  grns: GrnDoc[],
): Promise<Map<string, GrnMovementHistory>> {
  if (grns.length === 0) return new Map();
  const grnIds = grns.map((g) => g.id);

  const [allTxs, allOwnership] = await Promise.all([
    InventoryTransactionModel.find({ facilityId, grnId: { $in: grnIds } }).sort({ createdAt: 1 }).lean<InventoryTransactionDoc[]>().exec(),
    InternalMovementModel.find({ facilityId, grnId: { $in: grnIds }, movementType: 'TRANSFER_OWNERSHIP' }).lean<InternalMovementDoc[]>().exec(),
  ]);

  const challanIdSet = new Set<string>();
  const movRefIdSet = new Set<string>();
  const txsByGrn = new Map<string, InventoryTransactionDoc[]>();
  for (const t of allTxs) {
    const list = txsByGrn.get(t.grnId);
    if (list) list.push(t); else txsByGrn.set(t.grnId, [t]);
    if (t.referenceType === 'DELIVERY') challanIdSet.add(t.referenceId);
    if (t.referenceType === 'PUT_AWAY' && t.referenceId !== t.grnId && !t.referenceId.startsWith('mov-')) movRefIdSet.add(t.referenceId);
    else if (t.referenceId.startsWith('mov-')) movRefIdSet.add(stripGrnSuffix(t.referenceId, t.grnId));
  }
  const ownershipByGrn = new Map<string, InternalMovementDoc[]>();
  for (const m of allOwnership) {
    if (!m.grnId) continue;
    const list = ownershipByGrn.get(m.grnId);
    if (list) list.push(m); else ownershipByGrn.set(m.grnId, [m]);
  }
  const [challans, referencedMovs] = await Promise.all([
    challanIdSet.size ? DeliveryChallanModel.find({ id: { $in: [...challanIdSet] }, facilityId }).lean<DeliveryChallanDoc[]>().exec() : [],
    movRefIdSet.size ? InternalMovementModel.find({ id: { $in: [...movRefIdSet] }, facilityId }).lean<InternalMovementDoc[]>().exec() : [],
  ]);
  const challanMap = new Map(challans.map((c) => [c.id, c]));
  const movRefMap = new Map(referencedMovs.map((m) => [m.id, m]));
  return new Map(grns.map((g) => [g.id, buildGrnMovementHistory(g, txsByGrn.get(g.id) ?? [], ownershipByGrn.get(g.id) ?? [], challanMap, movRefMap)]));
}

export async function getGrnMovementHistory(facilityId: string, grnId: string): Promise<GrnMovementHistory | null> {
  const grn = await GrnModel.findOne({ id: grnId, facilityId }).lean<GrnDoc>().exec();
  return grn ? (await getGrnMovementHistoriesBatch(facilityId, [grn])).get(grn.id) ?? null : null;
}
