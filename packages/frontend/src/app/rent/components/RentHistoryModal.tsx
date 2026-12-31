'use client';

import React, { useMemo, useState } from 'react';
import { FileText, History } from 'lucide-react';
import { seasonYearForInwardDate, type DeliveryChallan, type RentSummaryDto } from '@cold-storage/contracts';
import { Button, Modal } from '@/components/ui';
import { PRINT_MESSAGES } from '@/components/ui/stateCopy';
import { printHtmlDocument } from '@/lib/print-document';
import {
  deriveRentHistoryDisplay,
  resolveSelectedHistoryDelivery,
} from '../hooks/rentHistoryModal.helper';
import { useGrnDeliveries } from '../hooks/useGrnDeliveries';
import { useResolvedAccountBillingRates } from '../hooks/useRentBillingCharges';
import { RentCashMemosTab } from './RentCashMemosTab';
import { RentHistoryModalFooter } from './RentHistoryModalFooter';
import { RentHistoryStatsGrid } from './RentHistoryStatsGrid';
import { RentOutwardHistoryTab } from './RentOutwardHistoryTab';
import styles from '../page.module.css';

interface RentHistoryModalProps {
  account: RentSummaryDto;
  selectedDeliveryId?: string;
  selectedFacilityId: string;
  canPrint: boolean;
  canCollect?: boolean;
  onClose: () => void;
  onOpenCollect?: (account: RentSummaryDto, delivery?: DeliveryChallan) => void;
}

export function RentHistoryModal({
  account,
  selectedDeliveryId,
  selectedFacilityId,
  canPrint,
  canCollect,
  onClose,
  onOpenCollect,
}: RentHistoryModalProps) {
  const [activeTab, setActiveTab] = useState<'cash-memos' | 'outward-history'>('cash-memos');
  const [printingReceiptNum, setPrintingReceiptNum] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [viewDeliveryId, setViewDeliveryId] = useState<string | undefined>(selectedDeliveryId);

  const { deliveries } = useGrnDeliveries(selectedFacilityId, account.grnId);
  const resolvedRates = useResolvedAccountBillingRates(account);
  const activeCount = deliveries.filter((d) => d.status !== 'REVERSED').length;
  const selectedDelivery = useMemo(
    () => resolveSelectedHistoryDelivery(deliveries, viewDeliveryId, account),
    [deliveries, viewDeliveryId, account],
  );

  const originSeason = seasonYearForInwardDate(new Date(account.inwardDate));
  const display = deriveRentHistoryDisplay(account, selectedDelivery);

  const handlePrintDocument = async (key: string, url: string, failureMessage: string) => {
    if (!selectedFacilityId) return;
    setPrintingReceiptNum(key);
    try {
      await printHtmlDocument({ url, popupBlockedMessage: PRINT_MESSAGES.popupBlocked, failureMessage });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : failureMessage);
    } finally {
      setPrintingReceiptNum(null);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={display.title}
      subtitle={display.subtitle}
      size="lg"
      footer={
        <RentHistoryModalFooter
          account={account}
          deliveries={deliveries}
          selectedDelivery={selectedDelivery}
          canCollect={canCollect}
          onClose={onClose}
          onOpenCollect={onOpenCollect}
        />
      }
    >
      <div className={styles.modalBody}>
        <div className={styles.headerRow}>
          <nav className={styles.actionGroup} role="tablist" aria-label="Rent details tabs">
            <Button role="tab" aria-selected={activeTab === 'cash-memos'} variant={activeTab === 'cash-memos' ? 'primary' : 'outline'}
              size="sm" onClick={() => setActiveTab('cash-memos')} leftIcon={<FileText size={14} aria-hidden="true" />}>
              Cash Memos & Bills
            </Button>
            <Button role="tab" aria-selected={activeTab === 'outward-history'} variant={activeTab === 'outward-history' ? 'primary' : 'outline'}
              size="sm" onClick={() => setActiveTab('outward-history')} leftIcon={<History size={14} aria-hidden="true" />}>
              Outward Rent History
            </Button>
          </nav>
          {selectedDeliveryId && activeCount > 1 && (
            <Button variant="outline" size="sm" onClick={() => setViewDeliveryId(viewDeliveryId ? undefined : selectedDeliveryId)}>
              {viewDeliveryId ? `View All GRN Bills (${activeCount})` : 'Selected Bill Only'}
            </Button>
          )}
        </div>

        <RentHistoryStatsGrid
          grnNumber={account.grnNumber}
          statRentLabel={display.statRentLabel}
          statTotalRent={display.statTotalRent}
          statPaid={display.statPaid}
          statRemaining={display.statRemaining}
        />

        {activeTab === 'cash-memos' ? (
          <RentCashMemosTab
            account={account}
            selectedDeliveryId={viewDeliveryId}
            selectedDeliveryChallanNumber={
              selectedDelivery?.challanNumber ??
              account.deliveryBills?.find((b) => b.deliveryId === viewDeliveryId)?.challanNumber
            }
            originSeason={originSeason}
            resolvedRates={resolvedRates}
            canPrint={canPrint}
            canCollect={canCollect}
            printingReceiptNum={printingReceiptNum}
            error={error}
            onPrintReceipt={(num) => void handlePrintDocument(num, `/api/facilities/${encodeURIComponent(selectedFacilityId)}/rent/receipts/${encodeURIComponent(num)}/print`, 'Failed to generate rent receipt')}
            onCollectDelivery={(delivery) => {
              onClose();
              onOpenCollect?.(account, delivery);
            }}
          />
        ) : (
          <RentOutwardHistoryTab
            facilityId={selectedFacilityId}
            account={account}
            resolvedRates={resolvedRates}
            canPrint={canPrint}
            printingReceiptNum={printingReceiptNum}
            onPrintReceipt={(num) => void handlePrintDocument(num, `/api/facilities/${encodeURIComponent(selectedFacilityId)}/rent/receipts/${encodeURIComponent(num)}/print`, 'Failed to generate rent receipt')}
          />
        )}
      </div>
    </Modal>
  );
}
