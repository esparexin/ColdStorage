'use client';

import React, { useEffect } from 'react';
import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { usePermissions } from '@/hooks/usePermissions';
import { useSettings } from '@/context/SettingsContext';
import { ORG_NAME_FALLBACK } from '@/lib/branding';
import { NAV_SECTIONS } from './sidebarNav.helper';
import styles from './SidebarNav.module.css';

interface SidebarNavProps {
  isOpen?: boolean;
  isCollapsed?: boolean;
  onClose?: () => void;
  onToggleCollapse?: () => void;
}

export function SidebarNav({
  isOpen = false,
  isCollapsed = false,
  onClose,
  onToggleCollapse,
}: SidebarNavProps) {
  const pathname = usePathname();
  const { hasPermission } = usePermissions();
  // Same source as the header, so the two cannot show different names.
  const { settings } = useSettings();
  const orgName = settings?.orgName || ORG_NAME_FALLBACK;
  const navRef = React.useRef<HTMLElement>(null);

  // Close mobile drawer on route change
  useEffect(() => {
    onClose?.();
  }, [pathname, onClose]);

  // Handle Escape key on mobile drawer
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Lock body scrolling when mobile drawer is open
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  useFocusTrap(navRef, isOpen, { focusTarget: 'first', listenOn: 'element' });

  return (
    <>
      {isOpen && (
        <div
          className={styles.drawerBackdrop}
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <nav
        ref={navRef}
        className={`${styles.sidebar} ${isOpen ? styles.sidebarOpen : ''} ${isCollapsed ? styles.sidebarCollapsed : ''}`}
        aria-label="Main navigation"
        id="sidebar-navigation"
        role="navigation"
        aria-modal={isOpen ? 'true' : undefined}
      >
        <div className={styles.brandArea}>
          <span className={styles.brandTitle}>{orgName}</span>
          {onToggleCollapse && (
            <button
              type="button"
              id="sidebar-collapse-toggle"
              className={styles.collapseToggleBtn}
              onClick={onToggleCollapse}
              aria-label={isCollapsed ? 'Expand navigation sidebar' : 'Collapse navigation sidebar'}
              aria-expanded={!isCollapsed}
              title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <Menu size={20} aria-hidden="true" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              className={styles.mobileCloseBtn}
              onClick={onClose}
              aria-label="Dismiss navigation menu"
            >
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>

      {NAV_SECTIONS.map((section) => {
        const allowedItems = section.items.filter((item) => hasPermission(item.permission));
        if (allowedItems.length === 0) {
          return null;
        }

        return (
          <div key={section.title} className={styles.navSection}>
            <span className={styles.sectionHeader}>{section.title}</span>
            <ul className={styles.navList} role="list">
              {allowedItems.map(({ href, label, icon: Icon }) => {
                const isActive = href === '/' ? pathname === '/' : pathname.startsWith(href);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      prefetch={false}
                      className={`${styles.navItem} ${isActive ? styles.active : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      title={label}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
    </>
  );
}
