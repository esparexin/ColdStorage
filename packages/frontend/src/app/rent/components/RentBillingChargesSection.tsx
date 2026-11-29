'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  toExcludedPeriodKeys,
  type DeliveryChallan,
  type RentExtension,
  type RentSummaryDto,
} from '@cold-storage/contracts';
import { Badge, Button, DataTable, FeedbackStates, type DataTableColumn } from '@/components/ui';
import { useCommodityRates } from '@/app/commodities/hooks/useCommodityRates';
import { deriveHamaliChargeFromSummary } from '../hooks/rentDisplay.helper';
import { useGrnDeliveries } from '../hooks/useGrnDeliveries';
import {
  buildRentCalculationRows,
  resolveBillingHamaliRate,
  resolveBillingOutwardRates,
  type RentCalculationRow,
} from '../hooks/rentBillingCharges.helper';
import { GatePassRentBillCard } from './GatePassRentBillCard';
import styles from '../page.module.css';

export interface RentBillingChargesSectionProps {
  account: RentSummaryDto;
  selectedDeliveryId?: string;
  originSeason: number;
  periodLabel: (ext: RentExtension) => string;
  canCollect?: boolean;
  onCollectDelivery?: (delivery: DeliveryChallan) => void;
  canPrint?: boolean;
  printingReceiptNum?: string | null;
  onPrintReceipt?: (receiptNumber: string) => void;
}

const calculationColumns: DataTableColumn<RentCalculationRow>[] = [
  {
    key: 'dates',
    header: 'Rent Dates',
    render: (r) => <span style={{ fontWeight: 'var(--font-medium)' }}>{r.dates}</span>,
  },
  {
    key: 'details',
    header: 'Rent Details',
    render: (r) => <span style={{ color: 'var(--color-text-secondary)' }}>{r.details}</span>,
  },
  {
    key: 'amount',
    header: 'Amount',
    align: 'right',
    render: (r) => (
      <span style={{ fontWeight: 'var(--font-semibold)', fontVariantNumeric: 'tabular-nums' }}>
        ₹{r.amount.toLocaleString('en-IN')}
      </span>
    ),
  },
];

export function RentBillingChargesSection({
  account,
  selectedDeliveryId,
  originSeason,
  periodLabel: _periodLabel,
  canCollect,
  onCollectDelivery,
  canPrint,
  printingReceiptNum,
  onPrintReceipt,
}: RentBillingChargesSectionProps) {
  const { deliveries, loading } = useGrnDeliveries(account.facilityId, account.grnId);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState(true);
  const activeDeliveries = useMemo(() => {
    const valid = deliveries
      .filter((d) => d.status !== 'REVERSED')
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    if (selectedDeliveryId) {
      const match = valid.filter((d) => d.id === selectedDeliveryId);
      if (match.length > 0) return match;
    }
    return valid;
  }, [deliveries, selectedDeliveryId]);

  const { rates: commodityRates, hamaliRate: commodityHamaliRate } = useCommodityRates(account.commodityId ?? null);
  const activeCommodityRate = useMemo(() => {
    const targetType = account.rentType === 'Monthly' ? 'Monthly' : 'Seasonal';
    return (
      commodityRates.find((r) => r.rentType === targetType && r.isActive) ??
      commodityRates.find((r) => r.isActive) ??
      commodityRates[0] ??
      null
    );
  }, [commodityRates, account.rentType]);

  const monthlyCommodityRate = useMemo(
    () => commodityRates.find((r) => r.rentType === 'Monthly' && r.isActive) ?? activeCommodityRate,
    [commodityRates, activeCommodityRate],
  );

  const excludePeriodKeys = useMemo(
    () => toExcludedPeriodKeys(account.extensions ?? []),
    [account.extensions],
  );

  const agreedRates = useMemo(
    () => resolveBillingOutwardRates(account, activeCommodityRate),
    [account, activeCommodityRate],
  );

  const monthlyRates = useMemo(
    () => (monthlyCommodityRate ? { small: monthlyCommodityRate.smallRate, big: monthlyCommodityRate.bigRate } : agreedRates),
    [monthlyCommodityRate, agreedRates],
  );

  const hamaliRate = useMemo(
    () => resolveBillingHamaliRate(account, { hamaliRate: commodityHamaliRate }),
    [account, commodityHamaliRate],
  );

  const hamaliDue = deriveHamaliChargeFromSummary(
    account.totalDue,
    account.rentAmount,
    account.extensions,
    account.hamaliShare,
  );
  const outwardCharges = account.outwardRentCharges ?? 0;
  const isBilledAtOutward =
    Boolean(selectedDeliveryId) ||
    outwardCharges > 0 ||
    (account.deliveredBags ?? 0) > 0 ||
    Boolean(account.deliveryBills && account.deliveryBills.length > 0) ||
    activeDeliveries.length > 0;
  const effectiveStorageAmount = isBilledAtOutward ? outwardCharges : account.rentAmount;

  const storageRentTotal =
    effectiveStorageAmount +
    account.extensions.reduce((sum, e) => sum + e.finalAmount, 0) +
    hamaliDue;

  const unsettledCount = useMemo(
    () => activeDeliveries.filter((d) => (d.rentRemainingBalance ?? d.rentCharge ?? 0) > 0).length,
    [activeDeliveries],
  );

  const rows: RentCalculationRow[] = useMemo(() => {
    if (isBilledAtOutward) return [];
    return buildRentCalculationRows({
      account,
      originSeason,
      effectiveStorageAmount,
      excludePeriodKeys,
      hamaliDue,
      hamaliRate,
    });
  }, [isBilledAtOutward, account, originSeason, effectiveStorageAmount, excludePeriodKeys, hamaliDue, hamaliRate]);

  return (
    <>
      {isBilledAtOutward ? (
        <div className={styles.billingSection}>
          {loading ? (
            <FeedbackStates.Loading label="Loading outward rent bills..." />
          ) : activeDeliveries.length === 0 ? (
            <FeedbackStates.Empty message="No outward or settlement billing transactions recorded for this lot yet." />
          ) : (
            <div className={styles.gatePassBillsList}>
              {canCollect && account.remainingBalance > 0 && unsettledCount > 1 && onCollectDelivery && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 'var(--space-2) var(--space-3)', background: 'var(--color-surface-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                  <div>
                    <strong style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)' }}>
                      Multiple Outward Bills Pending ({unsettledCount})
                    </strong>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                      Pay all pending gate passes in one single payment with a consolidated receipt
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onCollectDelivery(activeDeliveries.find((d) => (d.rentRemainingBalance ?? d.rentCharge ?? 0) > 0) ?? activeDeliveries[0])}
                  >
                    Pay All Dues (₹{account.remainingBalance.toLocaleString('en-IN')})
                  </Button>
                </div>
              )}
              {activeDeliveries.map((d, idx) => (
                <GatePassRentBillCard
                  key={d.id}
                  delivery={d}
                  index={idx}
                  account={account}
                  agreedRates={agreedRates}
                  monthlyRates={monthlyRates}
                  hamaliRate={hamaliRate}
                  excludePeriodKeys={excludePeriodKeys}
                  canCollect={canCollect}
                  onCollectDelivery={onCollectDelivery}
                  canPrint={canPrint}
                  printingReceiptNum={printingReceiptNum}
                  onPrintReceipt={onPrintReceipt}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className={styles.billingSection}>
          <div className={styles.billingHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <span className={styles.billingTitle}>Rent Calculation Breakdown</span>
              <Badge variant="neutral">{account.rentType}</Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsBreakdownOpen((prev) => !prev)}
              aria-expanded={isBreakdownOpen}
              leftIcon={isBreakdownOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            >
              {isBreakdownOpen ? 'Hide Breakdown' : 'View Breakdown'}
            </Button>
          </div>

          {isBreakdownOpen && (
            <DataTable<RentCalculationRow>
              columns={calculationColumns}
              rows={rows}
              rowKey={(r) => r.id}
              caption="Itemized storage rent and extensions calculation"
            />
          )}

          <div className={styles.billingTotalRow}>
            <span className={styles.billingTotalLabel}>Total Rent Payable</span>
            <span className={styles.billingTotalAmount}>
              ₹{storageRentTotal.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
      )}
    </>
  );
}
