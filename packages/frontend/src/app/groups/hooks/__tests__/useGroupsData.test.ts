import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  parseApiResponse: vi.fn(async () => ({ ok: true, data: { items: [] } })),
}));

vi.mock('@/lib/api-cache', () => ({
  cachedRequestWithAuth: (...args: unknown[]) => mockCachedRequestWithAuth(...args),
}));

import { useGroupsData } from '../useGroupsData';

function renderGroups(facilityId: string | null = 'fac-1') {
  hookCursor = 0;
  pendingEffects = [];
  const state = useGroupsData(facilityId);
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

describe('useGroupsData debounced server search', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    callbackSlots = [];
    effectSlots = [];
    pendingEffects = [];
    mockRequestApiJson.mockReset();
    mockCachedRequestWithAuth.mockReset();
    mockCachedRequestWithAuth.mockResolvedValue(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  });

  afterEach(() => {
    for (const slot of effectSlots) slot?.cleanup?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps input responsive while coalescing rapid typing into a single final search request', async () => {
    mockRequestApiJson.mockResolvedValue({
      items: [{ id: 'g-1', name: 'Ramesh Group' }],
      total: 1,
    });

    let view = renderGroups('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(1);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/groups?page=1&limit=20');

    // Simulate rapid typing on page 3: input updates immediately, zero intermediate requests fire
    view.setPage(3);
    view = renderGroups('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/groups?page=3&limit=20');

    view.setSearchTerm('r');
    view = renderGroups('fac-1');
    expect(view.searchTerm).toBe('r');
    expect(view.page).toBe(3);

    vi.advanceTimersByTime(80);
    view.setSearchTerm('ra');
    view = renderGroups('fac-1');
    expect(view.searchTerm).toBe('ra');

    vi.advanceTimersByTime(80);
    view.setSearchTerm('ram');
    view = renderGroups('fac-1');
    expect(view.searchTerm).toBe('ram');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);

    // Trailing whitespace after committed query does not trigger an extra search once committed
    vi.advanceTimersByTime(250);
    view = renderGroups('fac-1');
    await flushMicrotasks();

    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/groups?page=1&limit=20&search=ram');
    expect(view.page).toBe(1);

    // Appending trailing space keeps same trimmed search term and avoids redundant request
    view.setSearchTerm('ram ');
    view = renderGroups('fac-1');
    vi.advanceTimersByTime(300);
    view = renderGroups('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);

    // Subsequent pagination keeps active search term
    view.setPage(2);
    view = renderGroups('fac-1');
    await flushMicrotasks();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(4);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/groups?page=2&limit=20&search=ram');
  });

  it('prevents stale search responses from overwriting newer results via useRequestGuard', async () => {
    let resolveFirst!: (val: { items: Array<{ id: string; name: string }>; total: number }) => void;
    let resolveSecond!: (val: { items: Array<{ id: string; name: string }>; total: number }) => void;

    mockRequestApiJson
      .mockResolvedValueOnce({ items: [{ id: 'init', name: 'Initial' }], total: 1 })
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    let view = renderGroups('fac-1');
    await flushMicrotasks();

    // Commit first search ('old')
    view.setSearchTerm('old');
    view = renderGroups('fac-1');
    vi.advanceTimersByTime(250);
    view = renderGroups('fac-1');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);

    // Commit newer search ('new') before 'old' resolves
    view.setSearchTerm('new');
    view = renderGroups('fac-1');
    vi.advanceTimersByTime(250);
    view = renderGroups('fac-1');
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);

    // Newer request resolves first
    resolveSecond({ items: [{ id: 'g-new', name: 'New Group' }], total: 1 });
    await flushMicrotasks();
    view = renderGroups('fac-1');
    expect(view.groups.map((g) => g.id)).toEqual(['g-new']);
    expect(view.loading).toBe(false);

    // Stale first request resolves later and must be ignored
    resolveFirst({ items: [{ id: 'g-old', name: 'Old Group' }], total: 99 });
    await flushMicrotasks();
    view = renderGroups('fac-1');
    expect(view.groups.map((g) => g.id)).toEqual(['g-new']);
    expect(view.totalGroups).toBe(1);
    expect(view.loading).toBe(false);
  });

  it('preserves loading and error handling across debounced search failures and recovery', async () => {
    mockRequestApiJson
      .mockResolvedValueOnce({ items: [{ id: 'init', name: 'Initial' }], total: 1 })
      .mockRejectedValueOnce(new Error('Groups search failed'))
      .mockResolvedValueOnce({ items: [{ id: 'g-ok', name: 'Recovered' }], total: 1 });

    let view = renderGroups('fac-1');
    await flushMicrotasks();
    view = renderGroups('fac-1');
    expect(view.loading).toBe(false);
    expect(view.error).toBeNull();

    view.setSearchTerm('bad');
    view = renderGroups('fac-1');
    vi.advanceTimersByTime(250);
    view = renderGroups('fac-1');
    await flushMicrotasks();
    view = renderGroups('fac-1');
    expect(view.loading).toBe(false);
    expect(view.error).toBe('Groups search failed');

    view.setSearchTerm('');
    view = renderGroups('fac-1');
    vi.advanceTimersByTime(250);
    view = renderGroups('fac-1');
    await flushMicrotasks();
    view = renderGroups('fac-1');
    expect(view.loading).toBe(false);
    expect(view.error).toBeNull();
    expect(view.groups.map((g) => g.id)).toEqual(['g-ok']);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/groups?page=1&limit=20');
  });
});
