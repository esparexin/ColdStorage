import {
  formatChallanTransactionReason,
  isHybridBagCategory,
  isOutwardDeliveryBillId,
  resolveSeasonalElapsedPeriods,
  resolveUncompletedPeriodKeys,
  type DeliveryChallan,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { calculateConsolidatedGrandTotal, filterUnsettledDeliveries } from './collectPayment.helper';
import { resolveGatePassBillState, resolveOutwardEffectiveBagType } from './rentDeliveries.helper';

export interface RentModalPayAction {
  canPay: boolean;
  payAmount: number;
  payLabel: string;
  balanceLabel: string;
  displayedBalance: number;
  collectDelivery: DeliveryChallan | undefined;
  sumBillRemaining: number;
  balanceMismatchNote?: string;
}

/**
 * Aligns RentHistoryModalFooter's displayed amount and CollectPaymentModal target
 * strictly with backend-authorized payment allocation rules.
 */
export function resolveRentModalPayAction(params: {
  account: Pick<RentSummaryDto, 'remainingBalance' | 'totalPaid'>;
  deliveries: DeliveryChallan[];
  selectedDelivery?: DeliveryChallan;
}): RentModalPayAction {
  const { account, deliveries, selectedDelivery } = params;
  const active = deliveries
    .filter((d) => d.status !== 'REVERSED')
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  if (selectedDelivery) {
    const state = resolveGatePassBillState(account, selectedDelivery);
    return {
      canPay: !state.isSettled && state.remainingDue > 0,
      payAmount: state.remainingDue,
      payLabel: `Pay ₹${state.remainingDue.toLocaleString('en-IN')}`,
      balanceLabel: 'Bill Balance Due:',
      displayedBalance: state.remainingDue,
      collectDelivery: state.remainingDue > 0 ? selectedDelivery : undefined,
      sumBillRemaining: state.remainingDue,
    };
  }

  const unsettled = filterUnsettledDeliveries(active);
  const sumBillRemaining = Number(
    unsettled.reduce((sum, d) => sum + (d.rentRemainingBalance ?? d.rentCharge ?? 0), 0).toFixed(2),
  );
  const pendingOutward = unsettled.filter((d) => isOutwardDeliveryBillId(d.id));
  const pendingSettlement = unsettled.filter((d) => !isOutwardDeliveryBillId(d.id));
  const canConsolidate = pendingOutward.length > 1;

  if (active.length === 0 || (unsettled.length === 0 && account.remainingBalance > 0)) {
    const due = Math.max(0, account.remainingBalance);
    return {
      canPay: due > 0,
      payAmount: due,
      payLabel: `Pay ₹${due.toLocaleString('en-IN')}`,
      balanceLabel: 'Balance Due:',
      displayedBalance: due,
      collectDelivery: undefined,
      sumBillRemaining: due,
    };
  }

  let balanceMismatchNote: string | undefined;
  const diff = Number((account.remainingBalance - sumBillRemaining).toFixed(2));
  if (Math.abs(diff) > 0.01 && account.remainingBalance > 0) {
    balanceMismatchNote = diff > 0
      ? `GRN balance ₹${account.remainingBalance.toLocaleString('en-IN')} includes ₹${diff.toLocaleString('en-IN')} non-bill / held Hamali balance`
      : `Held / adjusted GRN balance: ₹${account.remainingBalance.toLocaleString('en-IN')}`;
  }

  if (canConsolidate) {
    const consolidatedOutwardTotal = calculateConsolidatedGrandTotal(pendingOutward);
    return {
      canPay: consolidatedOutwardTotal > 0,
      payAmount: consolidatedOutwardTotal,
      payLabel: pendingSettlement.length > 0
        ? `Pay Outward Bills (₹${consolidatedOutwardTotal.toLocaleString('en-IN')})`
        : `Pay ₹${consolidatedOutwardTotal.toLocaleString('en-IN')}`,
      balanceLabel: pendingSettlement.length > 0 ? 'Grand Total Due:' : 'Consolidated Outward Due:',
      displayedBalance: sumBillRemaining,
      collectDelivery: undefined,
      sumBillRemaining,
      balanceMismatchNote,
    };
  }

  const target = unsettled[0];
  if (!target) {
    return {
      canPay: false, payAmount: 0, payLabel: '', balanceLabel: 'Balance Due:',
      displayedBalance: 0, collectDelivery: undefined, sumBillRemaining: 0,
    };
  }
  const targetDue = Math.max(0, target.rentRemainingBalance ?? target.rentCharge ?? 0);
  const targetTitle = resolveGatePassBillState(account, target).billLabel;
  return {
    canPay: targetDue > 0 && account.remainingBalance > 0,
    payAmount: targetDue,
    payLabel: unsettled.length > 1
      ? `Pay ${targetTitle} (₹${targetDue.toLocaleString('en-IN')})`
      : `Pay ₹${targetDue.toLocaleString('en-IN')}`,
    balanceLabel: unsettled.length > 1 ? 'Grand Total Due:' : 'Balance Due:',
    displayedBalance: sumBillRemaining,
    collectDelivery: target,
    sumBillRemaining,
    balanceMismatchNote,
  };
}

export interface BillCardBreakdownContext {
  statusLabel: 'Paid' | 'Partial' | 'Unpaid';
  transactionReason: string;
  isHybridChallan: boolean;
  showOutwardBreakdown: boolean;
  effectiveExcludeKeys: string[];
  breakdownHamaliRate: number | undefined;
  effectiveSeasonalRates: { small: number; big: number };
  effectiveMonthlyRates: { small: number; big: number };
}

/** Resolves card breakdown props, sequential exclusion keys, and persisted snapshot overrides. */
export function resolveBillCardBreakdownContext(params: {
  account: Pick<RentSummaryDto, 'bagType' | 'rentType' | 'inwardDate'>;
  delivery: DeliveryChallan;
  isSettlementBill: boolean;
  isRepackingBill: boolean;
  isSettled: boolean;
  isPartiallyPaid: boolean;
  excludePeriodKeys: string[];
  agreedRates: { small: number; big: number };
  monthlyRates?: { small: number; big: number };
  hamaliRate?: number;
}): BillCardBreakdownContext {
  const {
    account, delivery: d, isSettlementBill, isRepackingBill,
    isSettled, isPartiallyPaid, excludePeriodKeys, agreedRates, monthlyRates, hamaliRate,
  } = params;
  const isHybridChallan = isHybridBagCategory(resolveOutwardEffectiveBagType(d, account.bagType));
  const hasSnapshotRates = Boolean(
    d.periodRatesByKey || d.yearlyHybridRates || d.bagPrice != null ||
    d.seasonalBagPrice != null || d.monthlyBagPrice != null ||
    d.billedSmallRate != null || d.billedBigRate != null,
  );
  const showOutwardBreakdown = !isSettlementBill || (!isRepackingBill && hasSnapshotRates);

  const effectiveExcludeKeys = (() => {
    if (!isSettlementBill) return excludePeriodKeys;
    const base = new Set([...excludePeriodKeys, ...resolveUncompletedPeriodKeys(account.inwardDate, d.date)]);
    if (d.periodRatesByKey && Object.keys(d.periodRatesByKey).length > 0) {
      for (const p of resolveSeasonalElapsedPeriods(account.inwardDate, d.date)) {
        if (!(p.key in d.periodRatesByKey)) base.add(p.key);
      }
    }
    return Array.from(base);
  })();

  const breakdownHamaliRate = isSettlementBill && (d.billedHamaliAmount ?? 0) === 0
    ? hamaliRate
    : (d.billedHamaliRate ?? hamaliRate);

  const hasBilledPair = !isHybridChallan && isSettlementBill && (d.billedSmallRate != null || d.billedBigRate != null);
  const snapPair = hasBilledPair
    ? { small: d.billedSmallRate ?? d.billedBigRate ?? agreedRates.small, big: d.billedBigRate ?? d.billedSmallRate ?? agreedRates.big }
    : agreedRates;
  const effectiveMonthlyRates = hasBilledPair && account.rentType === 'Monthly'
    ? snapPair
    : (monthlyRates ?? agreedRates);

  return {
    statusLabel: isSettled ? 'Paid' : isPartiallyPaid ? 'Partial' : 'Unpaid',
    transactionReason: formatChallanTransactionReason(d),
    isHybridChallan,
    showOutwardBreakdown,
    effectiveExcludeKeys,
    breakdownHamaliRate,
    effectiveSeasonalRates: snapPair,
    effectiveMonthlyRates,
  };
}
