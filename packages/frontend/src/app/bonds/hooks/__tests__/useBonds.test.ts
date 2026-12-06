import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Grn } from '@cold-storage/contracts';

type EffectEntry = { deps: unknown[] | undefined; cleanup?: (() => void) | void };

let hookCursor = 0;
let stateSlots: unknown[] = [];
let refSlots: Array<{ current: unknown }> = [];
let callbackSlots: Array<{ deps: unknown[] | undefined; fn: unknown }> = [];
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

import { useBonds } from '../useBonds';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('useBonds server-side pagination, filtering & guard', () => {
  function renderBonds(facilityId: string | null) {
    hookCursor = 0;
    pendingEffects = [];
    const state = useBonds(facilityId);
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
    effectSlots = [];
    pendingEffects = [];
    mockRequestApiJson.mockReset();
    mockRequestApiJson.mockResolvedValue({ items: [], total: 0 });
  });

  afterEach(() => {
    for (const slot of effectSlots) slot?.cleanup?.();
    vi.useRealTimers();
  });

  it('fetches 1 paginated bond page, maps status filters, debounces search, and supports server sort', async () => {
    mockRequestApiJson.mockResolvedValue({ items: [{ id: 'b1', grnNumber: '0011' } as Grn], total: 42 });

    renderBonds('fac-1');
    await flushMicrotasks();
    const view = renderBonds('fac-1');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(1);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20&isBondForLoan=true');
    expect(view.totalBonds).toBe(42);
    expect(view.totalPages).toBe(3);

    view.setPage(2);
    renderBonds('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=2&limit=20&isBondForLoan=true');

    view.setStatusFilter('LOAN_ACTIVE');
    renderBonds('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith(
      '/api/facilities/fac-1/grns?page=1&limit=20&isBondForLoan=true&loanStatus=TAKEN',
    );

    view.setSearchTerm('SBI');
    renderBonds('fac-1');
    vi.advanceTimersByTime(250);
    renderBonds('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith(
      '/api/facilities/fac-1/grns?page=1&limit=20&search=SBI&isBondForLoan=true&loanStatus=TAKEN',
    );

    view.onSortChange('customerName', 'asc');
    renderBonds('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith(
      '/api/facilities/fac-1/grns?page=1&limit=20&search=SBI&isBondForLoan=true&loanStatus=TAKEN&sortBy=customerName&sortDir=asc',
    );
  });

  it('discards stale responses when selected facility switches', async () => {
    const defer = <T,>() => {
      let resolve!: (v: T) => void;
      const promise = new Promise<T>((r) => { resolve = r; });
      return { promise, resolve };
    };
    const oldReq = defer<{ items: Grn[]; total: number }>();
    const newReq = defer<{ items: Grn[]; total: number }>();
    mockRequestApiJson
      .mockImplementationOnce(() => oldReq.promise)
      .mockImplementationOnce(() => newReq.promise);

    renderBonds('fac-1');
    renderBonds('fac-2');

    newReq.resolve({ items: [{ id: 'b-fac2', grnNumber: '2001' } as Grn], total: 1 });
    await flushMicrotasks();
    oldReq.resolve({ items: [{ id: 'b-fac1', grnNumber: '1001' } as Grn], total: 99 });
    await flushMicrotasks();

    const settled = renderBonds('fac-2');
    expect(settled.pagedGrns.map((g) => g.id)).toEqual(['b-fac2']);
    expect(settled.totalBonds).toBe(1);
  });
});
