import { afterEach, describe, expect, it, vi } from 'vitest';
import { isOutsideContainerClick, useOutsideDismiss } from '../useOutsideDismiss';

const effectCleanups: Array<() => void> = [];
let mockListeners: Record<string, Array<(e: MouseEvent) => void>> = {};

vi.mock('react', () => ({
  useRef: <T,>(initial: T) => ({ current: initial }),
  useEffect: (fn: () => void | (() => void)) => {
    const cleanup = fn();
    if (typeof cleanup === 'function') effectCleanups.push(cleanup);
  },
}));

describe('useOutsideDismiss', () => {
  afterEach(() => {
    while (effectCleanups.length > 0) effectCleanups.pop()?.();
    mockListeners = {};
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubDocument() {
    vi.stubGlobal('document', {
      addEventListener: (ev: string, fn: (e: MouseEvent) => void) => {
        (mockListeners[ev] ??= []).push(fn);
      },
      removeEventListener: (ev: string, fn: (e: MouseEvent) => void) => {
        mockListeners[ev] = (mockListeners[ev] ?? []).filter((cb) => cb !== fn);
      },
    });
  }

  it('isOutsideContainerClick distinguishes null, inside, and outside targets', () => {
    const insideTarget = {} as unknown as EventTarget;
    const outsideTarget = {} as unknown as EventTarget;
    const container = { contains: (target: unknown) => target === insideTarget };

    expect(isOutsideContainerClick(null, outsideTarget)).toBe(false);
    expect(isOutsideContainerClick(container, insideTarget)).toBe(false);
    expect(isOutsideContainerClick(container, outsideTarget)).toBe(true);
  });

  it('skips mousedown subscription when inactive', () => {
    stubDocument();
    const onDismiss = vi.fn();
    useOutsideDismiss({ current: null }, false, onDismiss);
    expect(mockListeners.mousedown ?? []).toHaveLength(0);
  });

  it('invokes onDismiss only for outside clicks when active and unsubscribes on cleanup', () => {
    stubDocument();
    const insideTarget = {};
    const outsideTarget = {};
    const containerRef = {
      current: { contains: (target: unknown) => target === insideTarget } as unknown as HTMLElement,
    };
    const onDismiss = vi.fn();

    useOutsideDismiss(containerRef, true, onDismiss);
    expect(mockListeners.mousedown).toHaveLength(1);

    mockListeners.mousedown[0]({ target: insideTarget } as unknown as MouseEvent);
    expect(onDismiss).not.toHaveBeenCalled();

    mockListeners.mousedown[0]({ target: outsideTarget } as unknown as MouseEvent);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    effectCleanups.pop()?.();
    expect(mockListeners.mousedown).toHaveLength(0);
  });
});
