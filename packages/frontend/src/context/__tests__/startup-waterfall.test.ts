import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type HookStore = { cursor: number; states: unknown[]; refs: Array<{ current: unknown }>; callbacks: Array<{ deps: unknown[] | undefined; fn: unknown }>; memos: Array<{ deps: unknown[] | undefined; value: unknown }>; effects: Array<{ deps: unknown[] | undefined; cleanup?: (() => void) | void } | undefined>; pendingEffects: Array<{ idx: number; fn: () => void | (() => void); deps: unknown[] | undefined }> };
const stores = new Map<string, HookStore>();
let activeSlot = 'auth';
const getStore = (): HookStore => {
  let s = stores.get(activeSlot);
  if (!s) {
    s = { cursor: 0, states: [], refs: [], callbacks: [], memos: [], effects: [], pendingEffects: [] };
    stores.set(activeSlot, s);
  }
  return s;
};
const depsChanged = (a: unknown[] | undefined, b: unknown[] | undefined) => !a || !b || a.length !== b.length || b.some((v, i) => !Object.is(v, a[i]));

vi.mock('react', () => {
  const hooks = {
    createContext: <T,>(defaultValue: T) => {
      const ctx = { _currentValue: defaultValue, Provider: (() => null) as unknown as { _ctx?: unknown } };
      ctx.Provider._ctx = ctx;
      return ctx;
    },
    useContext: <T,>(ctx: { _currentValue: T }) => ctx._currentValue,
    useState: <T,>(init: T | (() => T)) => {
      const s = getStore(); const idx = s.cursor++;
      if (!(idx in s.states)) s.states[idx] = typeof init === 'function' ? (init as () => T)() : init;
      return [s.states[idx] as T, (n: T | ((p: T) => T)) => { s.states[idx] = typeof n === 'function' ? (n as (p: T) => T)(s.states[idx] as T) : n; }] as const;
    },
    useRef: <T,>(init: T) => { const s = getStore(); const idx = s.cursor++; if (!(idx in s.refs)) s.refs[idx] = { current: init }; return s.refs[idx] as { current: T }; },
    useCallback: <T,>(fn: T, deps?: unknown[]) => {
      const s = getStore(); const idx = s.cursor++;
      if (!s.callbacks[idx] || depsChanged(s.callbacks[idx].deps, deps)) s.callbacks[idx] = { deps, fn };
      return s.callbacks[idx].fn as T;
    },
    useMemo: <T,>(fn: () => T, deps?: unknown[]) => {
      const s = getStore(); const idx = s.cursor++;
      if (!s.memos[idx] || depsChanged(s.memos[idx].deps, deps)) s.memos[idx] = { deps, value: fn() };
      return s.memos[idx].value as T;
    },
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const s = getStore(); const idx = s.cursor++;
      if (!s.effects[idx] || depsChanged(s.effects[idx]?.deps, deps)) s.pendingEffects.push({ idx, fn, deps });
    },
    createElement: (type: unknown, props: Record<string, unknown> | null) => ({ type, props }),
  };
  return { ...hooks, default: hooks };
});
vi.mock('react/jsx-runtime', () => ({ jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }), jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props }) }));

const { apiClientMock, getAuthExpiredCb, clearAuthExpiredCb } = vi.hoisted(() => {
  let expiredCb: (() => void) | null = null;
  return {
    getAuthExpiredCb: () => expiredCb,
    clearAuthExpiredCb: () => { expiredCb = null; },
    apiClientMock: {
      AUTH_BOOTSTRAP_OVERALL_TIMEOUT_MS: 5000, LOGIN_REQUEST_TIMEOUT_MS: 5000,
      executeSingleFlightRefresh: vi.fn(), fetchWithTimeout: vi.fn(), requestWithAuth: vi.fn(),
      setAccessToken: vi.fn(), setOnAuthExpired: vi.fn((cb: (() => void) | null) => { expiredCb = cb; }),
    },
  };
});

vi.mock('@/lib/api-client', () => apiClientMock);
vi.mock('../../lib/api-client', () => apiClientMock);
vi.mock('@/lib/api-cache', async () => import('../../lib/api-cache'));
vi.mock('@/lib/api-response', async () => import('../../lib/api-response'));
vi.mock('@/hooks/useRequestGuard', async () => import('../../hooks/useRequestGuard'));
vi.mock('@/lib/auth-errors', async () => import('../../lib/auth-errors'));

import { clearCache, getCachedEntryCount } from '../../lib/api-cache';
import { AuthProvider } from '../AuthContext';
import { FacilityProvider } from '../FacilityContext';
import { SettingsProvider } from '../SettingsContext';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function renderOne<T>(slotId: string, fn: (props: { children: null }) => unknown): T {
  activeSlot = slotId;
  getStore().cursor = 0;
  getStore().pendingEffects = [];
  const el = fn({ children: null }) as { type?: { _ctx?: { _currentValue: unknown } }; props?: { value?: T } };
  if (el?.type?._ctx && el.props) el.type._ctx._currentValue = el.props.value;
  return el?.props?.value as T;
}

function flushEffectsFor(slotId: string): void {
  const s = stores.get(slotId);
  if (!s) return;
  for (const eff of s.pendingEffects.splice(0)) {
    const prev = s.effects[eff.idx];
    if (prev?.cleanup) prev.cleanup();
    s.effects[eff.idx] = { deps: eff.deps, cleanup: eff.fn() };
  }
}

async function flushAll() {
  for (let i = 0; i < 6; i++) {
    const authVal = renderOne('auth', AuthProvider);
    flushEffectsFor('auth');
    const facVal = renderOne('facility', FacilityProvider);
    flushEffectsFor('facility');
    const setVal = renderOne('settings', SettingsProvider);
    flushEffectsFor('settings');
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    if (i === 5) return { authVal, facVal, setVal };
  }
  throw new Error('unreachable');
}

describe('Auth, Facility & Settings startup waterfall and cache isolation', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    stores.clear(); clearCache(); vi.clearAllMocks(); clearAuthExpiredCb();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { pathname: '/dashboard', search: '', replace: vi.fn(), href: '/dashboard' } } });
  });

  afterEach(() => {
    for (const s of stores.values()) for (const eff of s.effects) eff?.cleanup?.();
    clearCache();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
  });

  it('prewarms /api/settings and /api/facilities once on bootstrap and coalesces across providers', async () => {
    apiClientMock.executeSingleFlightRefresh.mockResolvedValueOnce({
      token: 'tok-a',
      user: { id: 'u1', username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', permissions: ['facility:view', 'dashboard:view'], facilityIds: ['fac-1'], mustChangePassword: false },
    });
    apiClientMock.requestWithAuth.mockImplementation(async (url: string) => {
      if (url === '/api/settings') return jsonResponse({ settings: { companyName: 'Arctic Co' }, isConfigured: true });
      if (url === '/api/facilities') return jsonResponse({ items: [{ id: 'fac-1', name: 'Main', code: 'M1' }] });
      return jsonResponse({}, 404);
    });

    const res = await flushAll();
    const facVal = res.facVal as { selectedFacilityId: string | null; availableFacilities: unknown[] };
    const setVal = res.setVal as { settings: { companyName: string } | null; isConfigured: boolean };

    const urls = apiClientMock.requestWithAuth.mock.calls.map((c) => c[0]);
    expect(urls.filter((u) => u === '/api/settings')).toHaveLength(1);
    expect(urls.filter((u) => u === '/api/facilities')).toHaveLength(1);
    expect(facVal.selectedFacilityId).toBe('fac-1');
    expect(facVal.availableFacilities).toHaveLength(1);
    expect(setVal.settings?.companyName).toBe('Arctic Co');
    expect(setVal.isConfigured).toBe(true);
  });

  it('skips /api/facilities without facility:view and skips all startup requests when mustChangePassword=true', async () => {
    apiClientMock.executeSingleFlightRefresh.mockResolvedValueOnce({
      token: 'tok-restricted',
      user: {
        id: 'u2', username: 'no.fac', fullName: 'Limited', role: 'CUSTOM',
        permissions: ['settings:view'], facilityIds: ['fac-9'], mustChangePassword: false,
      },
    });
    apiClientMock.requestWithAuth.mockResolvedValue(jsonResponse({ settings: { companyName: 'Co' }, isConfigured: true }));

    const restricted = await flushAll();
    const restrictedFac = restricted.facVal as { selectedFacilityId: string | null };
    const urls1 = apiClientMock.requestWithAuth.mock.calls.map((c) => c[0]);
    expect(urls1).toEqual(['/api/settings']);
    expect(restrictedFac.selectedFacilityId).toBe('fac-9');

    stores.clear(); clearCache(); vi.clearAllMocks();
    apiClientMock.executeSingleFlightRefresh.mockResolvedValueOnce({
      token: 'tok-pw',
      user: { id: 'u3', username: 'pw.user', fullName: 'PW', role: 'SUPER_ADMIN', permissions: ['facility:view'], facilityIds: ['fac-1'], mustChangePassword: true },
    });
    await flushAll();
    expect(apiClientMock.requestWithAuth).not.toHaveBeenCalled();

    // Falls back to static role matrix when permissions array is omitted
    stores.clear(); clearCache(); vi.clearAllMocks();
    apiClientMock.executeSingleFlightRefresh.mockResolvedValueOnce({
      token: 'tok-legacy',
      user: { id: 'u4', username: 'legacy', fullName: 'Legacy', role: 'OPERATOR', facilityIds: ['fac-1'], mustChangePassword: false },
    });
    apiClientMock.requestWithAuth.mockImplementation(async (url: string) =>
      url === '/api/facilities' ? jsonResponse({ items: [{ id: 'fac-1', name: 'Main', code: 'M1' }] }) : jsonResponse({ settings: {}, isConfigured: true }),
    );
    const legacy = await flushAll();
    expect((legacy.facVal as { availableFacilities: unknown[] }).availableFacilities).toHaveLength(1);
  });

  it('aborts in-flight prewarms and clears cache on logout, auth-expiry, and login switch', async () => {
    let signalA: AbortSignal | undefined;
    let rejectSlowA: ((reason?: unknown) => void) | undefined;

    apiClientMock.executeSingleFlightRefresh.mockResolvedValueOnce({
      token: 'tok-a',
      user: {
        id: 'uA', username: 'userA', fullName: 'A', role: 'OPERATOR',
        permissions: ['facility:view'], facilityIds: ['fac-a'], mustChangePassword: false,
      },
    });
    apiClientMock.requestWithAuth.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/facilities') {
        signalA = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          rejectSlowA = reject;
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      }
      return Promise.resolve(jsonResponse({ settings: { companyName: 'SessA' }, isConfigured: true }));
    });

    const initial = await flushAll();
    const auth = initial.authVal as { logout: () => Promise<void>; login: (u: string, p: string) => Promise<void> };
    expect(signalA?.aborted).toBe(false);

    // Logout while Session A /api/facilities is still pending
    await auth.logout();
    expect(signalA?.aborted).toBe(true);
    expect(getCachedEntryCount()).toBe(0);
    rejectSlowA?.(new DOMException('Aborted', 'AbortError'));

    // Session B logs in and receives Session B data only
    apiClientMock.fetchWithTimeout.mockResolvedValueOnce(
      jsonResponse({
        token: 'tok-b',
        user: { id: 'uB', username: 'userB', fullName: 'B', role: 'OPERATOR', permissions: ['facility:view'], facilityIds: ['fac-b'], mustChangePassword: false },
      }),
    );
    apiClientMock.requestWithAuth.mockImplementation(async (url: string) => {
      if (url === '/api/facilities') return jsonResponse({ items: [{ id: 'fac-b', name: 'Fac B', code: 'FB' }] });
      return jsonResponse({ settings: { companyName: 'SessB' }, isConfigured: true });
    });

    await auth.login('userB', 'Secret123!');
    const afterLogin = await flushAll();
    expect((afterLogin.facVal as { selectedFacilityId: string | null }).selectedFacilityId).toBe('fac-b');
    expect((afterLogin.setVal as { settings: { companyName: string } | null }).settings?.companyName).toBe('SessB');

    // Trigger auth expiry callback -> must wipe cache immediately
    expect(getCachedEntryCount()).toBeGreaterThan(0);
    getAuthExpiredCb()?.();
    expect(getCachedEntryCount()).toBe(0);
  });
});
