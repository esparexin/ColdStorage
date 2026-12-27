import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const mockRequestWithAuth = vi.fn();
vi.mock('../../../../lib/api-client', () => ({
  requestWithAuth: (...args: unknown[]) => mockRequestWithAuth(...args),
}));

import { useLiveGrnValidation } from '../useLiveGrnValidation';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('useLiveGrnValidation hook debouncing & abort guard', () => {
  let fieldErrors: Record<string, string> = {};
  const setFieldErrors: React.Dispatch<React.SetStateAction<Record<string, string>>> = (updater) => {
    fieldErrors = typeof updater === 'function' ? updater(fieldErrors) : updater;
  };

  function renderValidation(createGrnNumber: string, isEdit = false, facilityId = 'fac-1') {
    let result!: ReturnType<typeof useLiveGrnValidation>;
    let iterations = 0;
    do {
      stateDirty = false;
      hookCursor = 0;
      pendingEffects = [];
      result = useLiveGrnValidation({
        facilityId,
        createGrnNumber,
        isEdit,
        fieldError: fieldErrors.grnNumber,
        setFieldErrors,
      });
      for (const eff of pendingEffects) {
        effectSlots[eff.idx]?.cleanup?.();
        const cleanup = eff.fn();
        effectSlots[eff.idx] = { deps: eff.deps, cleanup };
      }
      iterations += 1;
    } while (stateDirty && iterations < 5);
    return result;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    callbackSlots = [];
    effectSlots = [];
    pendingEffects = [];
    fieldErrors = {};
    mockRequestWithAuth.mockReset();
  });

  afterEach(() => {
    for (const slot of effectSlots) {
      slot?.cleanup?.();
    }
    vi.useRealTimers();
  });

  it('coalesces 4-digit GRN validation at 250ms and flags duplicate match', async () => {
    mockRequestWithAuth.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [{ grnNumber: '0042' }] }),
    });

    const initial = renderValidation('');
    expect(initial.isCheckingGrn).toBe(false);
    expect(mockRequestWithAuth).not.toHaveBeenCalled();

    renderValidation('00');
    const pendingCheck = renderValidation('0041');
    expect(pendingCheck.isCheckingGrn).toBe(true);
    expect(mockRequestWithAuth).not.toHaveBeenCalled();

    renderValidation('0042');
    vi.advanceTimersByTime(249);
    renderValidation('0042');
    expect(mockRequestWithAuth).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    renderValidation('0042');
    await flushMicrotasks();
    const resolved = renderValidation('0042');

    expect(mockRequestWithAuth).toHaveBeenCalledTimes(1);
    expect(mockRequestWithAuth).toHaveBeenLastCalledWith(
      '/api/facilities/fac-1/grns?grnNumber=0042&limit=1&includeCounts=false',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(resolved.isCheckingGrn).toBe(false);
    expect(fieldErrors.grnNumber).toBe("GRN '0042' already exists for this facility.");
    expect(resolved.isGrnInvalid).toBe(true);
  });

  it('aborts in-flight check, ignores stale duplicate response, and clears duplicate error on <4 digits', async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveFetch!: (value: { ok: boolean; json: () => Promise<{ items: Array<{ grnNumber: string }> }> }) => void;

    mockRequestWithAuth.mockImplementation((_url: string, init?: { signal?: AbortSignal }) => {
      capturedSignal = init?.signal;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    });

    renderValidation('');
    renderValidation('0007');
    vi.advanceTimersByTime(250);
    renderValidation('0007');
    expect(mockRequestWithAuth).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    const cleared = renderValidation('000');
    expect(capturedSignal?.aborted).toBe(true);
    expect(cleared.isCheckingGrn).toBe(false);

    resolveFetch({ ok: true, json: async () => ({ items: [{ grnNumber: '0007' }] }) });
    await flushMicrotasks();
    renderValidation('000');
    expect(fieldErrors.grnNumber).toBeUndefined();
  });
});
