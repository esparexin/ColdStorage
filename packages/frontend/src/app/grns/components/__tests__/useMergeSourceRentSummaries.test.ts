import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Grn, RentSummaryDto } from '@cold-storage/contracts';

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

const mockRequestApiJson = vi.fn();
vi.mock('@/hooks/useRequestGuard', async () => import('../../../../hooks/useRequestGuard'));
vi.mock('@/lib/api-response', () => ({
  requestApiJson: (...args: unknown[]) => mockRequestApiJson(...args),
}));

import { useMergeSourceRentSummaries } from '../useMergeSourceRentSummaries';

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('useMergeSourceRentSummaries request-loop & guard behavior', () => {
  function renderSummaries(facilityId: string | undefined, target: Grn, sources: Grn[]) {
    let result!: Record<string, RentSummaryDto>;
    let iterations = 0;
    do {
      stateDirty = false;
      hookCursor = 0;
      pendingEffects = [];
      result = useMergeSourceRentSummaries(facilityId, target, sources);
      for (const eff of pendingEffects) {
        effectSlots[eff.idx]?.cleanup?.();
        const cleanup = eff.fn();
        effectSlots[eff.idx] = { deps: eff.deps, cleanup };
      }
      iterations += 1;
    } while (stateDirty && iterations < 5);
    return result;
  }

  const defer = <T,>() => {
    let resolve!: (v: T) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  beforeEach(() => {
    hookCursor = 0;
    stateSlots = [];
    refSlots = [];
    callbackSlots = [];
    effectSlots = [];
    pendingEffects = [];
    mockRequestApiJson.mockReset();
  });

  afterEach(() => {
    for (const slot of effectSlots) slot?.cleanup?.();
  });

  it('fetches each participating GRN exactly once even across staggered resolutions and fresh array refs', async () => {
    const d1 = defer<RentSummaryDto>();
    const d2 = defer<RentSummaryDto>();
    const d3 = defer<RentSummaryDto>();
    mockRequestApiJson
      .mockImplementationOnce(() => d1.promise)
      .mockImplementationOnce(() => d2.promise)
      .mockImplementationOnce(() => d3.promise);

    const target = { id: 'g1' } as Grn;
    const srcA = { id: 'g2' } as Grn;
    const srcB = { id: 'g3' } as Grn;

    renderSummaries('fac-1', target, [srcA, srcB]);
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);

    // Resolve g1 first; re-render with fresh object/array identities must NOT loop or re-request g2/g3
    d1.resolve({ grnId: 'g1', totalDue: 100 } as RentSummaryDto);
    await flushMicrotasks();
    renderSummaries('fac-1', { id: 'g1' } as Grn, [{ id: 'g2' } as Grn, { id: 'g3' } as Grn]);
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);

    d2.resolve({ grnId: 'g2', totalDue: 200 } as RentSummaryDto);
    d3.resolve({ grnId: 'g3', totalDue: 300 } as RentSummaryDto);
    await flushMicrotasks();

    const settled = renderSummaries('fac-1', target, [srcA, srcB]);
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);
    expect(Object.keys(settled).sort()).toEqual(['g1', 'g2', 'g3']);
    expect(settled.g2.totalDue).toBe(200);
  });

  it('avoids retry storms on failure while keeping failed summaries retryable on re-selection', async () => {
    const req1 = defer<RentSummaryDto>();
    const req2Fail = defer<RentSummaryDto>();
    mockRequestApiJson
      .mockImplementationOnce(() => req1.promise)
      .mockImplementationOnce(() => req2Fail.promise)
      .mockResolvedValueOnce({ grnId: 'g2', totalDue: 250 } as RentSummaryDto);

    const g1 = { id: 'g1' } as Grn;
    const g2 = { id: 'g2' } as Grn;
    renderSummaries('fac-1', g1, [g2]);
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);

    req2Fail.reject(new Error('Transient failure'));
    req1.resolve({ grnId: 'g1', totalDue: 100 } as RentSummaryDto);
    await flushMicrotasks();
    const afterFail = renderSummaries('fac-1', g1, [g2]);
    expect(afterFail.g1?.totalDue).toBe(100);
    expect(afterFail.g2).toBeUndefined();
    expect(mockRequestApiJson).toHaveBeenCalledTimes(2);

    // Deselect and re-select g2 -> failed GRN retries cleanly and succeeds without re-fetching g1
    renderSummaries('fac-1', g1, []);
    renderSummaries('fac-1', g1, [g2]);
    await flushMicrotasks();
    const retried = renderSummaries('fac-1', g1, [g2]);
    expect(mockRequestApiJson).toHaveBeenCalledTimes(3);
    expect(retried.g2?.totalDue).toBe(250);
  });

  it('resets state and discards stale responses when facility changes', async () => {
    const oldFacReq = defer<RentSummaryDto>();
    const newFacReq = defer<RentSummaryDto>();
    mockRequestApiJson
      .mockImplementationOnce(() => oldFacReq.promise)
      .mockImplementationOnce(() => newFacReq.promise);

    const g1 = { id: 'g1' } as Grn;
    renderSummaries('fac-1', g1, []);
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-1/rent/grn/g1');

    const switched = renderSummaries('fac-2', g1, []);
    expect(switched).toEqual({});
    expect(mockRequestApiJson).toHaveBeenLastCalledWith('/api/facilities/fac-2/rent/grn/g1');

    newFacReq.resolve({ grnId: 'g1', totalDue: 500 } as RentSummaryDto);
    await flushMicrotasks();
    oldFacReq.resolve({ grnId: 'g1', totalDue: 999 } as RentSummaryDto);
    await flushMicrotasks();

    const settled = renderSummaries('fac-2', g1, []);
    expect(settled.g1?.totalDue).toBe(500);
  });
});
