'use client';

import React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import styles from './AppHeader.module.css';

export function AppHeaderQuickActions() {
  const router = useRouter();
  const pathname = usePathname();
  const { hasPermission } = usePermissions();

  const canCreateGrn = hasPermission('grn:create');
  const canCreateDelivery = hasPermission('delivery:create');

  const handleInwardClick = () => {
    if (pathname === '/grns') {
      const ev = new CustomEvent('open-create-grn', { cancelable: true });
      const handled = !window.dispatchEvent(ev);
      if (handled) return;
    }
    router.push(canCreateGrn ? '/grns?action=create' : '/grns');
  };

  const handleOutwardClick = () => {
    if (pathname === '/deliveries') {
      window.dispatchEvent(new CustomEvent('switch-delivery-tab', { detail: 'issue' }));
    } else {
      router.push(canCreateDelivery ? '/deliveries?tab=issue' : '/deliveries');
    }
  };

  return (
    <div className={styles.quickActions}>
      <Button
        id="header-inward-btn"
        variant="secondary"
        size="sm"
        onClick={handleInwardClick}
        leftIcon={<Plus size={14} aria-hidden="true" />}
        className={styles.quickActionBtn}
        aria-label="Inward of Goods"
      >
        Inward
      </Button>
      <Button
        id="header-outward-btn"
        variant="secondary"
        size="sm"
        onClick={handleOutwardClick}
        leftIcon={<Plus size={14} aria-hidden="true" />}
        className={styles.quickActionBtn}
        aria-label="Outward Delivery Challan"
      >
        Outward
      </Button>
    </div>
  );
}
