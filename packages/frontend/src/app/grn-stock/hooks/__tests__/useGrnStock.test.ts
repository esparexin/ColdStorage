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
    if (!(idx in stateSlots)) stateSlots[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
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

const mockRequestApiJson = vi.fn();
vi.mock('@/app/grns/hooks/grnTabPersistence.helper', async () => import('../../../grns/hooks/grnTabPersistence.helper'));
vi.mock('@/hooks/useDebouncedValue', async () => import('../../../../hooks/useDebouncedValue'));
vi.mock('@/hooks/useRequestGuard', async () => import('../../../../hooks/useRequestGuard'));
vi.mock('@/lib/api-response', () => ({
  requestApiJson: (...args: unknown[]) => mockRequestApiJson(...args),
}));

import { useGrnStock } from '../useGrnStock';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('useGrnStock server-side pagination, stock meta & request guard', () => {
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
    vi.useFakeTimers();
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    callbackSlots = [];
    memoSlots = [];
    effectSlots = [];
    pendingEffects = [];
    mockRequestApiJson.mockReset();
    mockRequestApiJson.mockResolvedValue({
      items: [], total: 0, statusCounts: { all: 0, open: 0, closed: 0 }, mergeInMap: {},
    });
  });

  afterEach(() => {
    for (const slot of effectSlots) slot?.cleanup?.();
    vi.useRealTimers();
  });

  it('requests a single paginated stock page with complete-dataset statusCounts, mergeInMap, debounce, and sort', async () => {
    mockRequestApiJson.mockResolvedValue({
      items: [{ id: 'g-target', grnNumber: '0010', status: 'OPEN' } as Grn],
      total: 45,
      statusCounts: { all: 60, open: 45, closed: 15 },
      mergeInMap: { 'g-target': { sourceNumbers: ['0002'], date: '2026-04-01' } },
    });

    renderStock('fac-1');
    await flushMicrotasks();
    const view = renderStock('fac-1');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(1);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20&includeStockMeta=true');
    expect(view.tabCounts).toEqual({ all: 60, open: 45, closed: 15 });
    expect(view.filteredCount).toBe(45);
    expect(view.totalPages).toBe(3);
    expect(view.mergeInMap.get('g-target')?.sourceNumbers).toEqual(['0002']);

    view.setPage(2);
    renderStock('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=2&limit=20&includeStockMeta=true');

    view.setSearchTerm('0010');
    renderStock('fac-1');
    vi.advanceTimersByTime(250);
    renderStock('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith(
      '/api/facilities/fac-1/grns?page=1&limit=20&search=0010&includeStockMeta=true',
    );

    view.onSortChange('closingBags', 'asc');
    renderStock('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith(
      '/api/facilities/fac-1/grns?page=1&limit=20&search=0010&sortBy=closingBags&sortDir=asc&includeStockMeta=true',
    );
  });

  it('discards stale facility GRN stock responses when facility changes rapidly', async () => {
    const defer = <T,>() => {
      let resolve!: (v: T) => void;
      const promise = new Promise<T>((r) => { resolve = r; });
      return { promise, resolve };
    };
    const oldReq = defer<{ items: Grn[]; total: number }>();
    const newReq = defer<{ items: Grn[]; total: number; statusCounts: { all: number; open: number; closed: number } }>();
    mockRequestApiJson
      .mockImplementationOnce(() => oldReq.promise)
      .mockImplementationOnce(() => newReq.promise);

    renderStock('fac-1');
    renderStock('fac-2');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);

    newReq.resolve({
      items: [{ id: 'g-fac2', grnNumber: '2001', status: 'OPEN' } as Grn],
      total: 1,
      statusCounts: { all: 1, open: 1, closed: 0 },
    });
    await flushMicrotasks();
    oldReq.resolve({ items: [{ id: 'g-fac1', grnNumber: '1001', status: 'OPEN' } as Grn], total: 99 });
    await flushMicrotasks();

    const settled = renderStock('fac-2');
    expect(settled.grns.map((g) => g.id)).toEqual(['g-fac2']);
    expect(settled.loading).toBe(false);
  });
});
