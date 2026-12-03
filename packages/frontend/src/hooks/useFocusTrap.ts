'use client';

import { useEffect, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export interface UseFocusTrapOptions {
  /** Whether to focus the container element itself or the first focusable child on open. */
  focusTarget?: 'container' | 'first';
  /** Where to attach the keydown Tab listener ('document' for modals, 'element' for drawers). */
  listenOn?: 'document' | 'element';
}

/**
 * Traps keyboard Tab navigation inside a container element while active.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: UseFocusTrapOptions = {},
): void {
  const { focusTarget = 'first', listenOn = 'document' } = options;

  useEffect(() => {
    const container = containerRef.current;
    if (!active || !container) return;

    const focusable = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (focusTarget === 'container') {
      container.focus();
    } else {
      first?.focus();
    }

    if (listenOn === 'element' && focusable.length === 0) return;

    const handleTabKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };

    const target: Document | HTMLElement = listenOn === 'element' ? container : document;
    target.addEventListener('keydown', handleTabKey as EventListener);
    return () => target.removeEventListener('keydown', handleTabKey as EventListener);
  }, [active, containerRef, focusTarget, listenOn]);
}
