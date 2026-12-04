import {
  calculateRepackHamaliSummary,
  type Grn,
  type OperationalBagType,
  type OutwardBagCategory,
  type TransferPaymentDecision,
} from '@cold-storage/contracts';

export function formatTransferComposition(params: {
  isHybrid: boolean;
  remainingBags: number;
  confirmedSmallBags?: number | '';
  confirmedBigBags?: number | '';
}): string {
  if (params.isHybrid) {
    return `${params.remainingBags} Hybrid`;
  }
  const s = typeof params.confirmedSmallBags === 'number' ? params.confirmedSmallBags : 0;
  const b = typeof params.confirmedBigBags === 'number' ? params.confirmedBigBags : 0;
  return `${s} Small + ${b} Big`;
}

export function formatTransferHamali(params: {
  hamaliRate?: number | null;
  hamaliAmount?: number;
}): string {
  const rate = params.hamaliRate ?? 0;
  const amount = params.hamaliAmount ?? 0;
  if (rate > 0) {
    return `₹${rate}/bag (₹${amount.toLocaleString('en-IN')})`;
  }
  return 'None';
}

export function formatTransferSettlement(params: {
  effectiveDue: number;
  decision: TransferPaymentDecision;
  newCustomerName?: string;
}): string {
  if (params.effectiveDue <= 0) {
    return 'Fully Settled (₹0 due)';
  }
  if (params.decision === 'SETTLE_NOW') {
    return 'Settle Now (Rent bill generated against old customer)';
  }
  const target = params.newCustomerName ? `against ${params.newCustomerName}` : 'against new customer';
  return `Pay Later (Rent bill generated ${target})`;
}

export interface TransferOverviewRow {
  label: string;
  value: string;
  badgeVariant?: 'neutral';
  boldValue?: boolean;
  primaryValue?: boolean;
  dashedTop?: boolean;
}

export function buildTransferOverviewRows(params: {
  currentGrn: Grn;
  newCustomerName?: string;
  remainingBags: number;
  confirmedSmallBags?: number | '';
  confirmedBigBags?: number | '';
  isHybrid: boolean;
  resolvedChamber: string;
  hamaliRate?: number | null;
  hamaliAmount?: number;
  assessedRent: number;
  totalPaid: number;
  effectiveDue: number;
  decision: TransferPaymentDecision;
  movementDate: string;
  repackMode?: boolean;
  repackBagType?: OperationalBagType;
  repackSmall?: number | '';
  repackBig?: number | '';
  repackQuantity?: number | '';
  commodityHamaliRate?: number;
}): TransferOverviewRow[] {
  const { currentGrn, isHybrid, remainingBags, confirmedSmallBags, confirmedBigBags } = params;
  const totalLabor = params.hamaliAmount ?? 0;
  const totalApplicableRent = params.assessedRent + totalLabor;
  const isRepack = Boolean(params.repackMode);
  const repackSummary = calculateRepackHamaliSummary({
    isRepackSelected: isRepack,
    bagType: params.repackBagType,
    smallBags: params.repackSmall,
    bigBags: params.repackBig,
    quantity: params.repackQuantity,
    hamaliRate: params.commodityHamaliRate,
  });
  const displayHybrid = isRepack ? repackSummary.bagType === 'Hybrid' : isHybrid;
  const displayBags = isRepack ? repackSummary.totalBags : remainingBags;
  const displaySmall = isRepack ? params.repackSmall : confirmedSmallBags;
  const displayBig = isRepack ? params.repackBig : confirmedBigBags;

  const rows: TransferOverviewRow[] = [
    { label: 'GRN Number:', value: currentGrn.grnNumber, boldValue: true },
    { label: 'Previous Owner:', value: currentGrn.customerName },
    { label: 'New Owner:', value: params.newCustomerName || '', primaryValue: true, boldValue: true },
    { label: 'Transfer Date:', value: params.movementDate },
    { label: 'Destination Chamber:', value: params.resolvedChamber, boldValue: true },
    { label: 'Storage Mark:', value: currentGrn.storageMark || currentGrn.grnNumber },
    { label: 'Party Mark:', value: currentGrn.partyMark || 'None' },
  ];
  if (typeof currentGrn.totalBagsWeight === 'number' && currentGrn.totalBagsWeight > 0) {
    rows.push({ label: 'Total Weight:', value: `${currentGrn.totalBagsWeight} kg` });
  }
  rows.push(
    { label: 'Updated Total Bags:', value: `${displayBags} Bags` },
    { label: 'Confirmed Bag Type:', value: displayHybrid ? 'Hybrid' : 'S/B', badgeVariant: 'neutral' },
    {
      label: 'Bag Composition:',
      value: formatTransferComposition({
        isHybrid: displayHybrid, remainingBags: displayBags, confirmedSmallBags: displaySmall, confirmedBigBags: displayBig,
      }),
    },
    { label: 'Applicable Hamali:', value: formatTransferHamali({ hamaliRate: params.hamaliRate, hamaliAmount: totalLabor }) },
    ...(repackSummary.isRepackSelected
      ? [{ label: 'Repacking Hamali (del-rpk-):', value: formatTransferHamali({ hamaliRate: repackSummary.hamaliRate, hamaliAmount: repackSummary.hamaliCharge }) }]
      : []),
    { label: 'Total Rent Assessed:', value: `₹${totalApplicableRent.toLocaleString('en-IN')}`, dashedTop: true },
    { label: 'Already Paid:', value: `₹${params.totalPaid.toLocaleString('en-IN')}` },
    { label: 'Outstanding Balance:', value: `₹${params.effectiveDue.toLocaleString('en-IN')}`, boldValue: true },
    {
      label: 'Settlement Decision:',
      value: formatTransferSettlement({
        effectiveDue: params.effectiveDue,
        decision: params.decision,
        newCustomerName: params.newCustomerName,
      }),
      dashedTop: true,
    },
  );
  return rows;
}

export type { OutwardBagCategory };

