'use client';

import { useEffect, useRef, useState } from 'react';

export const DEFAULT_SEARCH_DEBOUNCE_MS = 250;

/**
 * Delays committing rapid state updates until `delayMs` elapses without a change.
 * Keeps controlled inputs immediate while coalescing rapid changes into a single downstream update.
 */
export function useDebouncedValue<T>(
  value: T,
  delayMs: number = DEFAULT_SEARCH_DEBOUNCE_MS,
  onCommit?: (nextValue: T) => void,
): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);
  const debouncedRef = useRef<T>(debouncedValue);
  debouncedRef.current = debouncedValue;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (Object.is(value, debouncedRef.current)) {
      return;
    }

    const timer = setTimeout(() => {
      debouncedRef.current = value;
      setDebouncedValue(value);
      onCommitRef.current?.(value);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debouncedValue;
}
