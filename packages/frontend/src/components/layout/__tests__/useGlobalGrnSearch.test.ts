import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Grn } from '@cold-storage/contracts';

type EffectEntry = { deps: unknown[] | undefined; cleanup?: (() => void) | void };

let hookCursor = 0;
let stateSlots: unknown[] = [];
let refSlots: Array<{ current: unknown }> = [];
let callbackSlots: Array<{ deps: unknown[] | undefined; fn: unknown }> = [];
let effectSlots: Array<EffectEntry | undefined> = [];
let pendingEffects: Array<{ idx: number; fn: () => void | (() => void); deps: unknown[] | undefined }> = [];
let stateDirty = false;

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
      const resolved = typeof next === 'function' ? (next as (prev: T) => T)(stateSlots[idx] as T) : next;
      if (!Object.is(stateSlots[idx], resolved)) {
        stateSlots[idx] = resolved;
        stateDirty = true;
      }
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

const mockPush = vi.fn();
const mockRequestApiJson = vi.fn();
let currentFacilityId: string | null = 'fac-1';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('@/context/FacilityContext', () => ({
  useFacility: () => ({ selectedFacilityId: currentFacilityId }),
}));

vi.mock('../../../hooks/useOutsideDismiss', () => ({
  useOutsideDismiss: vi.fn(),
}));

vi.mock('@/lib/api-response', () => ({
  requestApiJson: (...args: unknown[]) => mockRequestApiJson(...args),
}));

import { useGlobalGrnSearch } from '../useGlobalGrnSearch';

function renderSearch(onSelect?: (grn: Grn) => void) {
  let state!: ReturnType<typeof useGlobalGrnSearch>;
  let iterations = 0;
  do {
    stateDirty = false;
    hookCursor = 0;
    pendingEffects = [];
    state = useGlobalGrnSearch(onSelect);
    for (const eff of pendingEffects) {
      effectSlots[eff.idx]?.cleanup?.();
      const cleanup = eff.fn();
      effectSlots[eff.idx] = { deps: eff.deps, cleanup };
    }
    iterations += 1;
  } while (stateDirty && iterations < 5);
  return state;
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function advanceAndFlush(ms: number) {
  vi.advanceTimersByTime(ms);
  renderSearch();
  return flushMicrotasks();
}

describe('useGlobalGrnSearch debounced search & guard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    callbackSlots = [];
    effectSlots = [];
    pendingEffects = [];
    currentFacilityId = 'fac-1';
    mockPush.mockReset();
    mockRequestApiJson.mockReset();
    mockRequestApiJson.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    for (const slot of effectSlots) {
      slot?.cleanup?.();
    }
    vi.useRealTimers();
  });

  it('coalesces rapid typing at 250ms, skips trailing-space refetch, and clears immediately when emptied', async () => {
    let view = renderSearch();
    expect(mockRequestApiJson).not.toHaveBeenCalled();

    view.setQuery('0');
    view = renderSearch();
    expect(view.isOpen).toBe(true);
    expect(view.selectedIndex).toBe(-1);

    view.setQuery('00');
    renderSearch();
    view.setQuery('004');
    renderSearch();

    vi.advanceTimersByTime(249);
    renderSearch();
    expect(mockRequestApiJson).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    renderSearch();
    await flushMicrotasks();
    view = renderSearch();

    expect(mockRequestApiJson).toHaveBeenCalledTimes(1);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/grns?search=004&limit=8&includeCounts=false');

    // Trailing space keeps the same trimmed term and avoids an extra request
    view.setQuery('004 ');
    renderSearch();
    await advanceAndFlush(300);
    expect(mockRequestApiJson).toHaveBeenCalledTimes(1);

    // Clearing the input closes the dropdown and clears results immediately
    view.setQuery('');
    view = renderSearch();
    expect(view.isOpen).toBe(false);
    expect(view.results).toEqual([]);
  });

  it('ignores stale in-flight responses on newer query, facility switch, or clear', async () => {
    const defer = <T,>() => {
      let resolve!: (v: T) => void;
      const promise = new Promise<T>((r) => { resolve = r; });
      return { promise, resolve };
    };

    const req1 = defer<{ items: Grn[] }>();
    const req2 = defer<{ items: Grn[] }>();
    mockRequestApiJson.mockImplementationOnce(() => req1.promise).mockImplementationOnce(() => req2.promise);

    let view = renderSearch();
    view.setQuery('1001');
    renderSearch();
    vi.advanceTimersByTime(250);
    renderSearch();

    // Switch facility while req1 is still in flight
    currentFacilityId = 'fac-2';
    renderSearch();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-2/grns?search=1001&limit=8&includeCounts=false');

    req2.resolve({ items: [{ id: 'g-new', grnNumber: '1001' } as Grn] });
    await flushMicrotasks();
    req1.resolve({ items: [{ id: 'g-old', grnNumber: '1001' } as Grn] });
    await flushMicrotasks();
    view = renderSearch();
    expect(view.results.map((r) => r.id)).toEqual(['g-new']);

    // Start another query and clear input before resolution -> stale response ignored
    const req3 = defer<{ items: Grn[] }>();
    mockRequestApiJson.mockImplementationOnce(() => req3.promise);
    view.setQuery('2002');
    renderSearch();
    vi.advanceTimersByTime(250);
    view = renderSearch();
    view.setQuery('');
    renderSearch();
    req3.resolve({ items: [{ id: 'g-stale', grnNumber: '2002' } as Grn] });
    await flushMicrotasks();
    view = renderSearch();
    expect(view.results).toEqual([]);
    expect(view.isOpen).toBe(false);
    expect(view.loading).toBe(false);
  });

  it('supports keyboard navigation and selection parity', async () => {
    const grnA = { id: 'g1', grnNumber: '0001' } as Grn;
    const grnB = { id: 'g2', grnNumber: '0002' } as Grn;
    mockRequestApiJson.mockResolvedValue({ items: [grnA, grnB] });
    const onSelect = vi.fn();

    let view = renderSearch(onSelect);
    view.setQuery('000');
    renderSearch(onSelect);
    vi.advanceTimersByTime(250);
    renderSearch(onSelect);
    await flushMicrotasks();
    view = renderSearch(onSelect);
    expect(view.results).toHaveLength(2);

    const preventDefault = vi.fn();
    view.handleKeyDown({ key: 'ArrowDown', preventDefault } as unknown as React.KeyboardEvent<HTMLInputElement>);
    view = renderSearch(onSelect);
    expect(view.selectedIndex).toBe(0);

    view.handleKeyDown({ key: 'Enter', preventDefault } as unknown as React.KeyboardEvent<HTMLInputElement>);
    expect(onSelect).toHaveBeenCalledWith(grnA);
    expect(mockPush).toHaveBeenCalledWith('/grns?selectedGrnId=g1');

    const navView = renderSearch();
    navView.handleSelect(grnB);
    expect(mockPush).toHaveBeenCalledWith('/grns?selectedGrnId=g2');
  });
});
