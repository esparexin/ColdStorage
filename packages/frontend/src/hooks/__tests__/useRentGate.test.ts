import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RentSummaryDto } from '@cold-storage/contracts';

let hookCursor = 0;
let stateSlots: unknown[] = [];
let refSlots: Array<{ current: unknown }> = [];
let callbackSlots: Array<{ deps: unknown[] | undefined; fn: unknown }> = [];

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!prev || !next || prev.length !== next.length) return true;
  return next.some((v, i) => !Object.is(v, prev[i]));
}

vi.mock('react', () => ({
  useState: <T,>(initial: T | (() => T)) => {
    const idx = hookCursor++;
    if (!(idx in stateSlots)) {
      stateSlots[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
    }
    const setState = (next: T | ((prev: T) => T)) => {
      stateSlots[idx] = typeof next === 'function' ? (next as (prev: T) => T)(stateSlots[idx] as T) : next;
    };
    return [stateSlots[idx] as T, setState] as const;
  },
  useRef: <T,>(initial: T) => {
    const idx = hookCursor++;
    if (!(idx in refSlots)) refSlots[idx] = { current: initial };
    return refSlots[idx] as { current: T };
  },
  useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps?: unknown[]) => {
    const idx = hookCursor++;
    const prev = callbackSlots[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      callbackSlots[idx] = { deps, fn };
    }
    return callbackSlots[idx].fn as T;
  },
}));

const mockRequestApiJson = vi.fn();
vi.mock('@/hooks/useRequestGuard', async () => import('../useRequestGuard'));
vi.mock('@/lib/api-response', () => ({
  requestApiJson: (...args: unknown[]) => mockRequestApiJson(...args),
}));

import { useRentGate } from '../useRentGate';

function renderGate() {
  hookCursor = 0;
  return useRentGate();
}

describe('useRentGate stale-response & reset guard', () => {
  const defer = <T,>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
  };

  beforeEach(() => {
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    callbackSlots = [];
    mockRequestApiJson.mockReset();
  });

  it('discards out-of-order response from earlier GRN when newer GRN resolves first', async () => {
    const slow = defer<RentSummaryDto>();
    const fast = defer<RentSummaryDto>();
    mockRequestApiJson
      .mockImplementationOnce(() => slow.promise)
      .mockImplementationOnce(() => fast.promise);

    let view = renderGate();
    const firstCall = view.refreshRentGate('fac-1', 'grn-1');
    const secondCall = view.refreshRentGate('fac-1', 'grn-2');

    fast.resolve({ grnId: 'grn-2', totalDue: 222 } as RentSummaryDto);
    expect((await secondCall)?.grnId).toBe('grn-2');

    slow.resolve({ grnId: 'grn-1', totalDue: 111 } as RentSummaryDto);
    expect(await firstCall).toBeNull();

    view = renderGate();
    expect(view.rentSummary?.grnId).toBe('grn-2');
    expect(view.rentLoading).toBe(false);
  });

  it('invalidates in-flight request when resetRentGate is called before completion', async () => {
    const pending = defer<RentSummaryDto>();
    mockRequestApiJson.mockImplementationOnce(() => pending.promise);

    let view = renderGate();
    const fetchPromise = view.refreshRentGate('fac-1', 'grn-9');
    view.resetRentGate();

    pending.resolve({ grnId: 'grn-9', totalDue: 999 } as RentSummaryDto);
    expect(await fetchPromise).toBeNull();

    view = renderGate();
    expect(view.rentSummary).toBeNull();
    expect(view.rentLoading).toBe(false);
  });
});
