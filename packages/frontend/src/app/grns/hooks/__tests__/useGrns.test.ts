import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
    if (!prev || depsChanged(prev.deps, deps)) {
      callbackSlots[idx] = { deps, fn };
    }
    return callbackSlots[idx].fn as T;
  },
  useMemo: <T,>(fn: () => T, deps?: unknown[]) => {
    const idx = hookCursor++;
    const prev = memoSlots[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      memoSlots[idx] = { deps, value: fn() };
    }
    return memoSlots[idx].value as T;
  },
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const idx = hookCursor++;
    const prev = effectSlots[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      pendingEffects.push({ idx, fn, deps });
    }
  },
}));

const mockRequestApiJson = vi.fn();
const mockCachedRequestWithAuth = vi.fn();

vi.mock('@/hooks/useDebouncedValue', async () => import('../../../../hooks/useDebouncedValue'));
vi.mock('@/hooks/useRequestGuard', async () => import('../../../../hooks/useRequestGuard'));

vi.mock('@/lib/api-response', () => ({
  requestApiJson: (...args: unknown[]) => mockRequestApiJson(...args),
}));

vi.mock('@/lib/api-cache', () => ({
  cachedRequestWithAuth: (...args: unknown[]) => mockCachedRequestWithAuth(...args),
}));

import { useGrns } from '../useGrns';

const FACILITIES = [{ id: 'fac-1', name: 'Main Facility' }];

function renderGrns(facilityId: string | null = 'fac-1') {
  hookCursor = 0;
  pendingEffects = [];
  const state = useGrns(facilityId, FACILITIES);
  for (const eff of pendingEffects) {
    effectSlots[eff.idx]?.cleanup?.();
    const cleanup = eff.fn();
    effectSlots[eff.idx] = { deps: eff.deps, cleanup };
  }
  return state;
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function advanceAndFlush(ms: number) {
  vi.advanceTimersByTime(ms);
  renderGrns('fac-1');
  return flushMicrotasks();
}

describe('useGrns debounced server search', () => {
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
    mockCachedRequestWithAuth.mockReset();
    mockCachedRequestWithAuth.mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    vi.stubGlobal('window', {
      location: { search: '', href: 'http://localhost/grns' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      history: { replaceState: vi.fn() },
    });
  });

  afterEach(() => {
    for (const slot of effectSlots) slot?.cleanup?.();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps input responsive while coalescing rapid typing and preserving filters and pagination', async () => {
    mockRequestApiJson.mockResolvedValue({ items: [{ id: 'grn-1', grnNumber: '0042' }], total: 1 });

    let view = renderGrns('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(1);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20');

    view.setCustomerFilter('cust-1');
    renderGrns('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20&customerId=cust-1');

    view.setPage(3);
    renderGrns('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=3&limit=20&customerId=cust-1');

    view.setSearchTerm('0');
    view = renderGrns('fac-1');
    expect(view.searchTerm).toBe('0');
    expect(view.page).toBe(3);

    vi.advanceTimersByTime(80);
    view.setSearchTerm('00');
    renderGrns('fac-1');
    vi.advanceTimersByTime(80);
    view.setSearchTerm('0042');
    view = renderGrns('fac-1');
    expect(view.searchTerm).toBe('0042');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);

    await advanceAndFlush(250);
    view = renderGrns('fac-1');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(4);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20&customerId=cust-1&search=0042');
    expect(view.page).toBe(1);

    // Trailing whitespace does not trigger duplicate request
    view.setSearchTerm('0042 ');
    renderGrns('fac-1');
    await advanceAndFlush(300);
    expect(mockRequestApiJson).toHaveBeenCalledTimes(4);

    // Subsequent page navigation preserves active search term
    view.setPage(2);
    renderGrns('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(5);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=2&limit=20&customerId=cust-1&search=0042');

    // Controlled sort resets page to 1 and queries server with sortBy/sortDir
    view.onSortChange('bags', 'asc');
    renderGrns('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith(
      '/api/facilities/fac-1/grns?page=1&limit=20&customerId=cust-1&search=0042&sortBy=bags&sortDir=asc',
    );
  });

  it('prevents stale GRN search responses from overwriting newer results via useRequestGuard', async () => {
    let resolveFirst!: (val: { items: Array<{ id: string; grnNumber: string }>; total: number }) => void;
    let resolveSecond!: (val: { items: Array<{ id: string; grnNumber: string }>; total: number }) => void;
    mockRequestApiJson
      .mockResolvedValueOnce({ items: [{ id: 'init', grnNumber: '0001' }], total: 1 })
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    let view = renderGrns('fac-1');
    await flushMicrotasks();

    view.setSearchTerm('001'); renderGrns('fac-1'); vi.advanceTimersByTime(250); renderGrns('fac-1');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);

    view.setSearchTerm('002'); renderGrns('fac-1'); vi.advanceTimersByTime(250); renderGrns('fac-1');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);

    resolveSecond({ items: [{ id: 'g-new', grnNumber: '002' }], total: 1 });
    await flushMicrotasks();
    view = renderGrns('fac-1');
    expect(view.grns.map((g) => g.id)).toEqual(['g-new']);
    expect(view.loading).toBe(false);

    resolveFirst({ items: [{ id: 'g-old', grnNumber: '001' }], total: 99 });
    await flushMicrotasks();
    view = renderGrns('fac-1');
    expect(view.grns.map((g) => g.id)).toEqual(['g-new']);
    expect(view.totalGrns).toBe(1);
    expect(view.loading).toBe(false);
  });

  it('preserves loading and error handling across debounced search failures and recovery', async () => {
    mockRequestApiJson
      .mockResolvedValueOnce({ items: [{ id: 'init', grnNumber: '0001' }], total: 1 })
      .mockRejectedValueOnce(new Error('GRN search failed'))
      .mockResolvedValueOnce({ items: [{ id: 'g-ok', grnNumber: '0005' }], total: 1 });

    renderGrns('fac-1');
    await flushMicrotasks();
    let view = renderGrns('fac-1');
    expect(view.loading).toBe(false);
    expect(view.error).toBeNull();

    view.setSearchTerm('bad'); renderGrns('fac-1'); await advanceAndFlush(250);
    view = renderGrns('fac-1');
    expect(view.loading).toBe(false);
    expect(view.error).toBe('GRN search failed');

    view.setSearchTerm(''); renderGrns('fac-1'); await advanceAndFlush(250);
    view = renderGrns('fac-1');
    expect(view.loading).toBe(false);
    expect(view.error).toBeNull();
    expect(view.grns.map((g) => g.id)).toEqual(['g-ok']);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20');
  });
});
