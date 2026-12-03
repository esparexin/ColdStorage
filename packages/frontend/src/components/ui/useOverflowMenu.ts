'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getNextMenuFocusIndex, shouldMenuOpenUpward } from './overflowMenu.helper';

export function useOverflowMenu(visibleCount: number) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const checkPosition = useCallback(() => {
    if (!containerRef.current) return;
    const scrollParent = containerRef.current.closest('[class*="tableWrapper"]');
    setOpenUpward(
      shouldMenuOpenUpward({
        containerRect: containerRef.current.getBoundingClientRect(),
        scrollParentRect: scrollParent ? scrollParent.getBoundingClientRect() : null,
        viewportHeight: window.innerHeight,
        itemCount: visibleCount,
      }),
    );
  }, [visibleCount]);

  const toggleMenu = useCallback(() => {
    if (!open) {
      checkPosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  }, [open, checkPosition]);

  const handleClose = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    checkPosition();

    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleClose();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', checkPosition);
    window.addEventListener('scroll', checkPosition, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', checkPosition);
      window.removeEventListener('scroll', checkPosition, true);
    };
  }, [open, checkPosition, handleClose]);

  useEffect(() => {
    if (open && itemRefs.current.length > 0) {
      itemRefs.current.find((el) => el && !el.disabled)?.focus();
    }
  }, [open]);

  const handleMenuKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }

    const enabledElements = itemRefs.current.filter(
      (el): el is HTMLButtonElement => el !== null && !el.disabled,
    );
    if (!enabledElements.length) return;

    const currentIndex = enabledElements.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex = getNextMenuFocusIndex(e.key, currentIndex, enabledElements.length);
    if (nextIndex !== null) {
      e.preventDefault();
      enabledElements[nextIndex]?.focus();
    }
  }, []);

  return {
    open,
    setOpen,
    openUpward,
    containerRef,
    triggerRef,
    menuRef,
    itemRefs,
    toggleMenu,
    handleMenuKeyDown,
  };
}
