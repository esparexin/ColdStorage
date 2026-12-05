import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Grn } from '@cold-storage/contracts';

type EffectEntry = { deps: unknown[] | undefined; cleanup?: (() => void) | void };

let hookCursor = 0;
let stateSlots: unknown[] = [];
let refSlots: Array<{ current: unknown }> = [];
let callbackSlots: Array<{ deps: unknown[] | undefined; fn: unknown }> = [];
let memoSlots: Array<{ deps: unknown[] | undefined; value: unknown }> = [];
let effectSlots: Array<EffectEntry | undefined> = [];
let pendingEffects: Array<{ idx: number; fn: () => void | (() => void); deps: unknown[] | undefined }> = [];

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
    if (!prev || depsChanged(prev.deps, deps)) callbackSlots[idx] = { deps, fn };
    return callbackSlots[idx].fn as T;
  },
  useMemo: <T,>(fn: () => T, deps?: unknown[]) => {
    const idx = hookCursor++;
    const prev = memoSlots[idx];
    if (!prev || depsChanged(prev.deps, deps)) memoSlots[idx] = { deps, value: fn() };
    return memoSlots[idx].value as T;
  },
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const idx = hookCursor++;
    const prev = effectSlots[idx];
    if (!prev || depsChanged(prev.deps, deps)) pendingEffects.push({ idx, fn, deps });
  },
}));

const mockFetchAllFacilityGrns = vi.fn();
vi.mock('@/hooks/useRequestGuard', async () => import('../../../../hooks/useRequestGuard'));
vi.mock('@/lib/fetch-facility-grns', () => ({
  fetchAllFacilityGrns: (...args: unknown[]) => mockFetchAllFacilityGrns(...args),
}));

import { useGrnStock } from '../useGrnStock';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('useGrnStock facility isolation & request guard', () => {
  function renderStock(selectedFacilityId: string | null, canViewGrnStock = true) {
    hookCursor = 0;
    pendingEffects = [];
    const state = useGrnStock({ selectedFacilityId, canViewGrnStock });
    for (const eff of pendingEffects) {
      effectSlots[eff.idx]?.cleanup?.();
      const cleanup = eff.fn();
      effectSlots[eff.idx] = { deps: eff.deps, cleanup };
    }
    return state;
  }

  beforeEach(() => {
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    callbackSlots = [];
    memoSlots = [];
    effectSlots = [];
    pendingEffects = [];
    mockFetchAllFacilityGrns.mockReset();
  });

  afterEach(() => {
    for (const slot of effectSlots) slot?.cleanup?.();
  });

  it('discards stale facility GRN stock responses when facility changes rapidly', async () => {
    const defer = <T,>() => {
      let resolve!: (v: T) => void;
      const promise = new Promise<T>((r) => { resolve = r; });
      return { promise, resolve };
    };
    const oldReq = defer<{ ok: true; items: Grn[] }>();
    const newReq = defer<{ ok: true; items: Grn[] }>();
    mockFetchAllFacilityGrns
      .mockImplementationOnce(() => oldReq.promise)
      .mockImplementationOnce(() => newReq.promise);

    renderStock('fac-1');
    renderStock('fac-2');
    expect(mockFetchAllFacilityGrns).toHaveBeenCalledTimes(2);

    newReq.resolve({ ok: true, items: [{ id: 'g-fac2', grnNumber: '2001', status: 'OPEN' } as Grn] });
    await flushMicrotasks();
    oldReq.resolve({ ok: true, items: [{ id: 'g-fac1', grnNumber: '1001', status: 'OPEN' } as Grn] });
    await flushMicrotasks();

    const settled = renderStock('fac-2');
    expect(settled.grns.map((g) => g.id)).toEqual(['g-fac2']);
    expect(settled.loading).toBe(false);
  });
});
