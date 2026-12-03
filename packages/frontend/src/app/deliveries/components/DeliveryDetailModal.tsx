'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import type { DeliveryChallan } from '@cold-storage/contracts';
import { Badge, Button, Modal } from '@/components/ui';
import styles from '../page.module.css';

interface DeliveryDetailModalProps {
  delivery: DeliveryChallan;
  onClose: () => void;
  canPrint: boolean;
  printingId: string | null;
  onPrintChallan: (challanId: string) => void;
}

export function DeliveryDetailModal({
  delivery,
  onClose,
  canPrint,
  printingId,
  onPrintChallan,
}: DeliveryDetailModalProps) {
  const detailItems: Array<{
    label: string;
    value: React.ReactNode;
    valueStyle?: React.CSSProperties;
    itemStyle?: React.CSSProperties;
  }> = [
    {
      label: 'Delivery Date',
      value: new Date(delivery.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }),
    },
    {
      label: 'Status',
      value: <Badge variant={delivery.status === 'ISSUED' ? 'success' : 'neutral'}>{delivery.status}</Badge>,
    },
    { label: 'Customer', value: delivery.customerName },
    { label: 'Commodity', value: delivery.commodityName },
    { label: 'Chamber', value: `Chamber ${delivery.chamber}` },
    { label: 'Small Bags Dispatched', value: `${delivery.smallBags.toLocaleString('en-IN')} Bags` },
    { label: 'Big Bags Dispatched', value: `${delivery.bigBags.toLocaleString('en-IN')} Bags` },
    { label: 'Total Delivered Bags', value: `${delivery.totalBags.toLocaleString('en-IN')} Bags` },
    ...(delivery.rentCharge != null && delivery.rentCharge > 0
      ? [{
          label: 'Rent Charge',
          value: `₹${delivery.rentCharge.toLocaleString('en-IN')}`,
          valueStyle: { color: 'var(--color-primary-text)', fontWeight: 'var(--font-bold)' },
        }]
      : []),
    { label: 'Marks', value: delivery.marks || '—' },
    { label: 'GP Number', value: delivery.gpNumber || '—' },
    { label: 'Vehicle Number', value: delivery.vehicleNumber || '—' },
    { label: 'Driver Name', value: delivery.driverName || '—' },
    { label: 'Outward Weight', value: delivery.weight != null ? `${delivery.weight.toLocaleString('en-IN')} kg` : '—' },
    { label: 'Remarks', value: delivery.remarks || '—', itemStyle: { gridColumn: 'span 2' } },
  ];

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Delivery Challan: ${delivery.challanNumber}`}
      subtitle={`GRN Source: ${delivery.grnNumber}`}
      size="lg"
      footer={
        <>
          {canPrint && (
            <Button
              variant="primary"
              onClick={() => onPrintChallan(delivery.id)}
              disabled={printingId === delivery.id}
              isLoading={printingId === delivery.id}
              leftIcon={<Printer size={15} aria-hidden="true" />}
            >
              Print Delivery Challan
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className={styles.modalBody}>
        <div className={styles.detailGrid}>
          {detailItems.map((item) => (
            <div key={item.label} className={styles.detailItem} style={item.itemStyle}>
              <span className={styles.detailLabel}>{item.label}</span>
              <span className={styles.detailValue} style={item.valueStyle}>{item.value}</span>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
