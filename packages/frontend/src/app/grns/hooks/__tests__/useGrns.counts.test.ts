import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type EffectEntry = { deps: unknown[] | undefined; cleanup?: (() => void) | void };
let hookCursor = 0;
let stateSlots: unknown[] = [];
let refSlots: Array<{ current: unknown }> = [];
let callbackSlots: Array<{ deps: unknown[] | undefined; fn: unknown }> = [];
let memoSlots: Array<{ deps: unknown[] | undefined; value: unknown }> = [];
let effectSlots: Array<EffectEntry | undefined> = [];
let pendingEffects: Array<{ idx: number; fn: () => void | (() => void); deps: unknown[] | undefined }> = [];

const depsChanged = (a?: unknown[], b?: unknown[]) => !a || !b || a.length !== b.length || b.some((v, i) => !Object.is(v, a[i]));

vi.mock('react', () => ({
  useState: <T,>(initial: T | (() => T)) => {
    const idx = hookCursor++;
    if (!(idx in stateSlots)) stateSlots[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [stateSlots[idx] as T, (n: T | ((p: T) => T)) => { stateSlots[idx] = typeof n === 'function' ? (n as (p: T) => T)(stateSlots[idx] as T) : n; }] as const;
  },
  useRef: <T,>(initial: T) => (refSlots[hookCursor++] ??= { current: initial }) as { current: T },
  useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps?: unknown[]) => {
    const idx = hookCursor++;
    if (!callbackSlots[idx] || depsChanged(callbackSlots[idx].deps, deps)) callbackSlots[idx] = { deps, fn };
    return callbackSlots[idx].fn as T;
  },
  useMemo: <T,>(fn: () => T, deps?: unknown[]) => {
    const idx = hookCursor++;
    if (!memoSlots[idx] || depsChanged(memoSlots[idx].deps, deps)) memoSlots[idx] = { deps, value: fn() };
    return memoSlots[idx].value as T;
  },
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const idx = hookCursor++;
    if (!effectSlots[idx] || depsChanged(effectSlots[idx]?.deps, deps)) pendingEffects.push({ idx, fn, deps });
  },
}));

const mockRequestApiJson = vi.fn();
const mockCachedRequestWithAuth = vi.fn();
vi.mock('@/hooks/useDebouncedValue', async () => import('../../../../hooks/useDebouncedValue'));
vi.mock('@/hooks/useRequestGuard', async () => import('../../../../hooks/useRequestGuard'));
vi.mock('@/lib/api-response', () => ({ requestApiJson: (...args: unknown[]) => mockRequestApiJson(...args) }));
vi.mock('@/lib/api-cache', () => ({ cachedRequestWithAuth: (...args: unknown[]) => mockCachedRequestWithAuth(...args) }));

import { useGrns } from '../useGrns';

function renderGrns(facilityId = 'fac-1') {
  hookCursor = 0;
  pendingEffects = [];
  const state = useGrns(facilityId, [{ id: 'fac-1', name: 'Main Facility' }, { id: 'fac-2', name: 'Branch' }]);
  for (const eff of pendingEffects) {
    effectSlots[eff.idx]?.cleanup?.();
    effectSlots[eff.idx] = { deps: eff.deps, cleanup: eff.fn() };
  }
  return state;
}

const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

describe('useGrns includeCounts optimization', () => {
  beforeEach(() => {
    hookCursor = 0; stateSlots = []; refSlots = []; callbackSlots = []; memoSlots = []; effectSlots = []; pendingEffects = [];
    if (typeof sessionStorage !== 'undefined') sessionStorage.clear();
    mockRequestApiJson.mockReset();
    mockCachedRequestWithAuth.mockReset().mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
    vi.stubGlobal('window', {
      location: { search: '', href: 'http://localhost/grns' },
      addEventListener: vi.fn(), removeEventListener: vi.fn(), history: { replaceState: vi.fn() },
    });
  });

  afterEach(() => {
    for (const s of effectSlots) s?.cleanup?.();
    vi.unstubAllGlobals();
  });

  it('skips redundant tab counts after initial load and refreshes counts on manual refresh or facility switch', async () => {
    const initialCounts = { all: 25, active: 15, partial: 5, pendingPayment: 2, closed: 3, merged: 0 };
    mockRequestApiJson.mockResolvedValue({ items: [{ id: 'grn-1', grnNumber: '0001' }], total: 25, counts: initialCounts });

    let view = renderGrns('fac-1');
    await flush();
    view = renderGrns('fac-1');
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20');
    expect(view.tabCounts).toEqual(initialCounts);

    view.setPage(2); renderGrns('fac-1'); await flush();
    view = renderGrns('fac-1');
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=2&limit=20&includeCounts=false');
    expect(view.tabCounts).toEqual(initialCounts);

    view.setStatusFilter('ACTIVE'); view = renderGrns('fac-1'); await flush();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20&tab=ACTIVE&includeCounts=false');

    await view.fetchGrns();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20&tab=ACTIVE');

    renderGrns('fac-2'); await flush();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-2/grns?page=1&limit=20&tab=ACTIVE');

    renderGrns(null as unknown as string); await flush();
    renderGrns('fac-2'); await flush();
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-2/grns?page=1&limit=20&tab=ACTIVE');
  });

  it('initializes searchTerm synchronously from URL search param in a single request', async () => {
    vi.stubGlobal('window', {
      location: { search: '?search=0042', href: 'http://localhost/grns?search=0042' },
      addEventListener: vi.fn(), removeEventListener: vi.fn(), history: { replaceState: vi.fn() },
    });
    mockRequestApiJson.mockResolvedValue({ items: [{ id: 'grn-42', grnNumber: '0042' }], total: 1 });

    const view = renderGrns('fac-1');
    await flush();
    expect(view.searchTerm).toBe('0042');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(1);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?page=1&limit=20&search=0042');
  });
});
