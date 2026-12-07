import { isMovementSettlementBillId, isRepackLaborBillId, type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
import { formatRemainingDue, formatRentStructure } from './rentDisplay.helper';

export interface RentHistoryDisplaySummary {
  title: string;
  subtitle: string;
  statRentLabel: string;
  statTotalRent: string;
  statPaid: string;
  statRemaining: string;
}

/**
 * Resolves the selected delivery challan for RentHistoryModal from loaded deliveries,
 * falling back to the embedded RentSummaryDto.deliveryBills snapshot when needed.
 */
export function resolveSelectedHistoryDelivery(
  deliveries: DeliveryChallan[],
  selectedDeliveryId: string | undefined,
  account: Pick<RentSummaryDto, 'deliveryBills' | 'customerName' | 'commodityName'>,
): DeliveryChallan | undefined {
  if (!selectedDeliveryId) return undefined;
  const valid = deliveries.filter((d) => d.status !== 'REVERSED');
  const match = valid.find((d) => d.id === selectedDeliveryId);
  if (match) return match;

  const bill = account.deliveryBills?.find((b) => b.deliveryId === selectedDeliveryId);
  if (!bill) return undefined;

  return {
    id: bill.deliveryId,
    challanNumber: bill.challanNumber,
    gpNumber: bill.gpNumber,
    date: bill.date,
    totalBags: bill.totalBags,
    smallBags: bill.smallBags,
    bigBags: bill.bigBags,
    rentCharge: bill.rentCharge,
    rentTotalPaid: bill.rentTotalPaid,
    rentRemainingBalance: bill.rentRemainingBalance,
    status: 'ISSUED',
    customerName: account.customerName,
    commodityName: account.commodityName,
  } as unknown as DeliveryChallan;
}

/**
 * Derives modal title, subtitle, and summary StatCard values for RentHistoryModal.
 */
export function deriveRentHistoryDisplay(
  account: RentSummaryDto,
  selectedDelivery: DeliveryChallan | undefined,
): RentHistoryDisplaySummary {
  const isOutwardAssessed =
    (account.outwardRentCharges ?? 0) > 0 || (account.deliveredBags ?? 0) > 0;
  const isRepackingSelection = Boolean(
    isRepackLaborBillId(selectedDelivery?.id) || selectedDelivery?.remarks?.startsWith('Repacking'),
  );
  const isMovementSettlement = isMovementSettlementBillId(selectedDelivery?.id);
  const isZeroMovementSettlement = Boolean(
    isMovementSettlement && (selectedDelivery?.rentRemainingBalance ?? selectedDelivery?.rentCharge ?? 0) === 0,
  );
  const isSettledDelivery =
    account.remainingBalance <= 0 ||
    isZeroMovementSettlement ||
    ((selectedDelivery?.rentRemainingBalance ?? 0) === 0 &&
      (selectedDelivery?.rentTotalPaid ?? 0) > 0);

  const statTotalRent = selectedDelivery
    ? `₹${(selectedDelivery.rentCharge ?? 0).toLocaleString('en-IN')}`
    : formatRentStructure(account);
  const statPaid = selectedDelivery
    ? `₹${(isSettledDelivery ? (selectedDelivery.rentCharge ?? 0) : (selectedDelivery.rentTotalPaid ?? 0)).toLocaleString('en-IN')}`
    : `₹${account.totalPaid.toLocaleString('en-IN')}`;
  const statRemaining = selectedDelivery
    ? isSettledDelivery
      ? '₹0 (Settled)'
      : `₹${(selectedDelivery.rentRemainingBalance ?? 0).toLocaleString('en-IN')}`
    : formatRemainingDue(account);

  const title = selectedDelivery
    ? isRepackingSelection
      ? `Cash Memos & Rent Bill: Repacking (${selectedDelivery.challanNumber})`
      : isMovementSettlement
        ? `Cash Memos & Rent Bill: Settlement (${selectedDelivery.challanNumber})`
        : `Cash Memos & Rent Bill: Gate Pass ${selectedDelivery.challanNumber}${selectedDelivery.gpNumber ? ` (${selectedDelivery.gpNumber})` : ''}`
    : account.mergedIntoGrnNumber
      ? `Cash Memos & Rent Bill: GRN merge out - Into #${account.mergedIntoGrnNumber}`
      : `Cash Memos & Rent History: ${account.grnNumber}`;

  const subtitle = selectedDelivery
    ? `${account.customerName} · GRN: ${account.grnNumber}`
    : account.mergedIntoGrnNumber
      ? `${account.customerName} · GRN merge out into #${account.mergedIntoGrnNumber}`
      : account.remarks && account.remarks.includes('[MERGE RECEIVED')
        ? `${account.customerName} · Merged Consignment`
        : account.customerName;

  const statRentLabel = selectedDelivery
    ? isRepackingSelection
      ? 'Repacking Bill'
      : isMovementSettlement
        ? 'Settlement Bill'
        : 'Total Outward Rent'
    : isOutwardAssessed
      ? 'Total Outward Rent'
      : account.mergedIntoGrnNumber
        ? 'Total Billed (Merge Out)'
        : account.rentAmount === 0 &&
            (account.outwardRentCharges ?? 0) === 0 &&
            (!account.deliveryBills || account.deliveryBills.length === 0)
          ? 'Rent Status'
          : 'Total Billed';

  return {
    title,
    subtitle,
    statRentLabel,
    statTotalRent,
    statPaid,
    statRemaining,
  };
}
