'use client';

import React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { triggerInwardQuickAction } from './appHeaderQuickActions.helper';
import styles from './AppHeader.module.css';

export function AppHeaderQuickActions() {
  const router = useRouter();
  const pathname = usePathname();
  const { hasPermission } = usePermissions();

  const canCreateGrn = hasPermission('grn:create');
  const canCreateDelivery = hasPermission('delivery:create');

  const handleInwardClick = () => {
    triggerInwardQuickAction({
      pathname,
      canCreateGrn,
      target: window,
      push: (href) => router.push(href),
    });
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
