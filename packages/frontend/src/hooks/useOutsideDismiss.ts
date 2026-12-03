'use client';

import { useEffect, useRef, type RefObject } from 'react';

export function isOutsideContainerClick(
  container: Pick<HTMLElement, 'contains'> | null,
  target: EventTarget | null,
): boolean {
  return Boolean(container && !container.contains(target as Node));
}

/**
 * Calls `onDismiss` when a `mousedown` event lands outside `containerRef`
 * while `active` is true. Keeps callback in a ref to prevent listener churn.
 */
export function useOutsideDismiss(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  onDismiss: () => void,
): void {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!active) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (isOutsideContainerClick(containerRef.current, e.target)) {
        onDismissRef.current();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [active, containerRef]);
}
