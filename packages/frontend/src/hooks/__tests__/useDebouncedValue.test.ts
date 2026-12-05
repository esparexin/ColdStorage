import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type EffectEntry = { deps: unknown[] | undefined; cleanup?: (() => void) | void; fn: () => void | (() => void) };

let hookCursor = 0;
let stateSlots: unknown[] = [];
let refSlots: Array<{ current: unknown }> = [];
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
    if (!(idx in refSlots)) {
      refSlots[idx] = { current: initial };
    }
    return refSlots[idx] as { current: T };
  },
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const idx = hookCursor++;
    const prev = effectSlots[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      pendingEffects.push({ idx, fn, deps });
    }
  },
}));

import { DEFAULT_SEARCH_DEBOUNCE_MS, useDebouncedValue } from '../useDebouncedValue';

function renderHook<T>(fn: () => T): T {
  hookCursor = 0;
  pendingEffects = [];
  const result = fn();
  for (const eff of pendingEffects) {
    effectSlots[eff.idx]?.cleanup?.();
    const cleanup = eff.fn();
    effectSlots[eff.idx] = { deps: eff.deps, cleanup, fn: eff.fn };
  }
  return result;
}

function unmountAllEffects() {
  for (const slot of effectSlots) {
    slot?.cleanup?.();
  }
}

describe('useDebouncedValue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    effectSlots = [];
    pendingEffects = [];
  });

  afterEach(() => {
    unmountAllEffects();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the initial value immediately without scheduling a timer', () => {
    const onCommit = vi.fn();
    const result = renderHook(() => useDebouncedValue('initial', DEFAULT_SEARCH_DEBOUNCE_MS, onCommit));
    expect(result).toBe('initial');
    expect(vi.getTimerCount()).toBe(0);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('coalesces rapid value changes and commits only the final value after delayMs', () => {
    const onCommit = vi.fn();
    let input = '';
    const render = () => renderHook(() => useDebouncedValue(input, DEFAULT_SEARCH_DEBOUNCE_MS, onCommit));

    expect(render()).toBe('');

    input = 'r';
    expect(render()).toBe('');
    vi.advanceTimersByTime(100);

    input = 'ra';
    expect(render()).toBe('');
    vi.advanceTimersByTime(100);

    input = 'ram';
    expect(render()).toBe('');
    expect(onCommit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(249);
    expect(onCommit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('ram');
    expect(render()).toBe('ram');
  });

  it('cancels pending commit if value reverts to already committed value before delay elapses', () => {
    const onCommit = vi.fn();
    let input = 'alpha';
    const render = () => renderHook(() => useDebouncedValue(input, DEFAULT_SEARCH_DEBOUNCE_MS, onCommit));

    render();
    input = 'alpha-x';
    render();
    vi.advanceTimersByTime(100);

    input = 'alpha';
    render();
    vi.advanceTimersByTime(500);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('cleans up pending timer on unmount', () => {
    const onCommit = vi.fn();
    let input = '';
    renderHook(() => useDebouncedValue(input, DEFAULT_SEARCH_DEBOUNCE_MS, onCommit));
    input = 'pending';
    renderHook(() => useDebouncedValue(input, DEFAULT_SEARCH_DEBOUNCE_MS, onCommit));

    expect(vi.getTimerCount()).toBe(1);
    unmountAllEffects();
    vi.advanceTimersByTime(500);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
