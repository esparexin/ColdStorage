'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import type { Grn, GrnMovementHistory } from '@cold-storage/contracts';
import { Badge, Button, DataTable, Modal } from '@/components/ui';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { useSettings } from '@/context/SettingsContext';
import { ORG_NAME_FALLBACK } from '@/lib/branding';
import { formatDisplayDate } from '@/lib/date-format';
import { printHtmlString } from '@/lib/print-document';
import { parseMovementRow } from '../utils/grnMovementView.helper';
import { resolveGrnStockStatus } from '../utils/grnStockMovementColumn.helper';
import { renderGrnStockHtml } from '../utils/renderGrnStockHtml';
import { MOVEMENT_COLUMNS, type MovementTableRow } from './GrnMovementColumns';
import styles from '../page.module.css';

interface GrnStockMovementModalProps {
  selectedGrn: Grn;
  history: GrnMovementHistory | null;
  loadingLedger: boolean;
  ledgerError: string | null;
  onClose: () => void;
  onRetry: () => void;
}

export function GrnStockMovementModal({
  selectedGrn,
  history,
  loadingLedger,
  ledgerError,
  onClose,
  onRetry,
}: GrnStockMovementModalProps) {
  const { settings } = useSettings();
  const orgName = settings?.orgName || ORG_NAME_FALLBACK;
  const movementRows = React.useMemo<MovementTableRow[]>(
    () =>
      (history?.entries ?? []).map((entry) => ({
        entry,
        parsed: parseMovementRow(entry, selectedGrn.bagType),
      })),
    [history?.entries, selectedGrn.bagType],
  );

  const handlePrint = () => {
    if (!history) return;
    printHtmlString(renderGrnStockHtml(history, orgName, selectedGrn.bagType));
  };

  const inwardDate = history ? formatDisplayDate(history.inwardDate) : '—';

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`GRN Stock Movement — ${selectedGrn.grnNumber}`}
      subtitle={`${selectedGrn.customerName} · ${selectedGrn.commodityName} · ${selectedGrn.chamber} · Inward: ${inwardDate}`}
      size="xl"
      className={styles.ledgerModal}
      footer={
        <>
          {history && (
            <Button variant="primary" onClick={handlePrint} leftIcon={<Printer size={15} aria-hidden="true" />}>
              Print
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className={styles.modalBody}>
        {loadingLedger ? (
          <FeedbackStates.Loading label="Loading GRN stock movement..." />
        ) : ledgerError ? (
          <FeedbackStates.Error title="Error loading movement" message={ledgerError} onRetry={onRetry} />
        ) : !history ? (
          <FeedbackStates.Empty message="No movement history available for this GRN." />
        ) : (
          <div className={styles.movementView}>
            <div className={styles.summaryRow}>
              <div className={styles.summaryCard}>
                <span className={styles.summaryLabel}>Opening Stock</span>
                <span className={styles.summaryValue}>
                  {history.totalInwardBags.toLocaleString('en-IN')}
                  <span className={styles.summaryUnit}> Bags</span>
                </span>
              </div>
              <div className={styles.summaryCard}>
                <span className={styles.summaryLabel}>Total Outward</span>
                <span className={`${styles.summaryValue} ${styles.summaryOutward}`}>
                  {history.netDeliveredBags.toLocaleString('en-IN')}
                  <span className={styles.summaryUnit}> Bags</span>
                </span>
              </div>
              <div className={styles.summaryCard}>
                <span className={styles.summaryLabel}>Current Stock</span>
                <span className={`${styles.summaryValue} ${styles.summaryBalance}`}>
                  {history.currentClosingBags.toLocaleString('en-IN')}
                  <span className={styles.summaryUnit}> Bags</span>
                </span>
              </div>
              <div className={styles.summaryCard}>
                <span className={styles.summaryLabel}>Status</span>
                {(() => {
                  const stockStatus = resolveGrnStockStatus({
                    status: history.status, bags: history.totalInwardBags, closingBags: history.currentClosingBags,
                  });
                  return (
                    <Badge variant={stockStatus === 'CLOSED' ? 'neutral' : 'warning'} style={{ marginTop: 'var(--space-1)' }}>
                      {stockStatus}
                    </Badge>
                  );
                })()}
              </div>
            </div>

            <div className={styles.movementTableSection}>
              <DataTable
                columns={MOVEMENT_COLUMNS}
                rows={movementRows}
                rowKey={(row, idx) => `${row.entry.grnId}-${row.entry.type}-${idx}`}
                caption="Customer Bag Movement"
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
