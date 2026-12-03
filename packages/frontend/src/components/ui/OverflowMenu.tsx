'use client';

import React from 'react';
import { MoreVertical } from 'lucide-react';
import { Button } from './Button';
import { useOverflowMenu } from './useOverflowMenu';
import styles from './OverflowMenu.module.css';

export interface OverflowMenuItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  id?: string;
}

export interface OverflowMenuProps {
  items: OverflowMenuItem[];
  ariaLabel?: string;
  id?: string;
  triggerVariant?: 'outline' | 'ghost';
  triggerSize?: 'sm' | 'md';
}

export function OverflowMenu({
  items,
  ariaLabel = 'More actions',
  id,
  triggerVariant = 'outline',
  triggerSize = 'sm',
}: OverflowMenuProps) {
  const visibleItems = items.filter(Boolean);
  const {
    open,
    setOpen,
    openUpward,
    containerRef,
    triggerRef,
    menuRef,
    itemRefs,
    toggleMenu,
    handleMenuKeyDown,
  } = useOverflowMenu(visibleItems.length);

  if (!visibleItems.length) return null;

  return (
    <div
      ref={containerRef}
      className={styles.container}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Button
        ref={triggerRef}
        id={id}
        variant={triggerVariant}
        size={triggerSize}
        onClick={toggleMenu}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={ariaLabel}
        leftIcon={<MoreVertical size={13} aria-hidden="true" />}
      />

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={ariaLabel}
          className={`${styles.menu} ${openUpward ? styles.menuUpward : ''}`}
          onKeyDown={handleMenuKeyDown}
        >
          {visibleItems.map((item, idx) => (
            <button
              key={item.key}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              id={item.id}
              role="menuitem"
              type="button"
              disabled={item.disabled}
              title={item.title}
              className={`${styles.menuItem} ${item.danger ? styles.menuItemDanger : ''}`}
              onClick={() => {
                if (item.disabled) return;
                item.onClick();
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              {item.icon && <span className={styles.itemIcon}>{item.icon}</span>}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
