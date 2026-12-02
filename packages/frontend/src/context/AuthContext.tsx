'use client';

/**
 * AuthContext — owns authenticated user state, bootstrap lifecycle, and login/logout actions.
 * Access token lives exclusively in api-client.ts (browser memory).
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { TokenPayload, UserSummary } from '@cold-storage/contracts';
import { AUTH_BOOTSTRAP_OVERALL_TIMEOUT_MS, LOGIN_REQUEST_TIMEOUT_MS, executeSingleFlightRefresh, fetchWithTimeout, requestWithAuth, setAccessToken, setOnAuthExpired } from '@/lib/api-client';
import { LoginApiError, parseLoginResponse } from '@/lib/auth-errors';

export type SessionUser = TokenPayload & { fullName: string };

interface AuthContextValue {
  user: SessionUser | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function toSessionUser(raw: UserSummary & { userId?: string }): SessionUser {
  return {
    userId: raw.userId ?? raw.id ?? '',
    username: raw.username,
    fullName: raw.fullName,
    role: raw.role,
    roleId: raw.roleId,
    permissions: raw.permissions as TokenPayload['permissions'],
    facilityIds: raw.facilityIds,
    mustChangePassword: Boolean(raw.mustChangePassword),
  };
}

/**
 * Single canonical GET /me reader (Phase 3 de-dupe).
 * Previously `refreshUserFromMe` and the `changePassword` fallback each
 * implemented their own `/api/auth/me` fetch+parse. Both now share this.
 */
async function fetchMeRaw(): Promise<UserSummary | null> {
  try {
    const meRes = await requestWithAuth('/api/auth/me');
    if (!meRes.ok) return null;
    const meData = (await meRes.json()) as { user: UserSummary };
    return meData.user ?? null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // ---------------------------------------------------------------------------
  // Bootstrap: attempt silent refresh on mount.
  // While isLoading === true, ResponsiveShell renders the full-page spinner.
  //
  // Phase 3 hardening: race the single-flight refresh against an overall
  // deadline so stacked sequential windows (refresh 12s + retry-once 2×12s)
  // can never hold the gate toward ~48s. Per-fetch 12s still bounds each
  // HTTP call; this bounds their sum. On deadline expiry we resolve null so
  // the gate falls through to the login form instead of spinning.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const refreshTask = executeSingleFlightRefresh<UserSummary>();
        const deadlineTask = new Promise<null>((resolve) => {
          setTimeout(() => resolve(null), AUTH_BOOTSTRAP_OVERALL_TIMEOUT_MS);
        });
        const result = await Promise.race([refreshTask, deadlineTask]);
        if (cancelled) return;

        if (result?.user) {
          setUser(toSessionUser(result.user));
        } else {
          setAccessToken(null);
          setUser(null);
        }
      } catch {
        if (!cancelled) {
          setAccessToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setOnAuthExpired(() => {
      setUser(null);
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        const returnUrl = window.location.pathname + window.location.search;
        const target = `/login?returnUrl=${encodeURIComponent(returnUrl)}&expired=true`;
        if (typeof window.location?.replace === 'function') {
          window.location.replace(target);
        } else {
          window.location.href = target;
        }
      }
    });
    return () => setOnAuthExpired(null);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    let res: Response;
    try {
      res = await fetchWithTimeout(
        '/api/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ username, password }),
        },
        LOGIN_REQUEST_TIMEOUT_MS,
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new LoginApiError('Connection timed out. Please check your network and try again.', 408);
      }
      throw err;
    }

    const data = await parseLoginResponse<UserSummary>(res);
    setAccessToken(data.token);
    const mapped = toSessionUser(data.user);
    // Top-level mustChangePassword (from login response) wins when present;
    // otherwise fall back to the embedded user record. Canonical contract
    // keeps password-only flow — no OTP/MFA second step.
    mapped.mustChangePassword = Boolean(data.mustChangePassword ?? data.user.mustChangePassword);
    setUser(mapped);
  }, []);

  const logout = useCallback(async () => {
    try {
      await requestWithAuth('/api/auth/logout', { method: 'POST' });
    } catch {
      // best-effort logout
    } finally {
      setAccessToken(null);
      setUser(null);
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        if (typeof window.location?.replace === 'function') {
          window.location.replace('/login');
        } else {
          window.location.href = '/login';
        }
      }
    }
  }, []);

  const refreshUserFromMe = useCallback(async (): Promise<boolean> => {
    const raw = await fetchMeRaw();
    if (!raw) return false;
    setUser(toSessionUser(raw));
    return true;
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const res = await requestWithAuth('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? 'Password change failed');
      }

      // DB now holds mustChangePassword=false. Re-login mints a fresh access
      // token + refresh cookie. If the captured username is stale/missing,
      // resolve it from the canonical /me record instead of inventing state.
      const capturedUsername = user?.username;
      try {
        if (capturedUsername) {
          await login(capturedUsername, newPassword);
          return;
        }
        const meRaw = await fetchMeRaw();
        if (meRaw?.username) {
          await login(meRaw.username, newPassword);
          return;
        }
        // Last resort: sync user state from the authoritative record so the
        // forced-change modal does not render stale mustChangePassword=true.
        await refreshUserFromMe();
      } catch (reloginErr: unknown) {
        // Sessions and access tokens were revoked server-side by change-password;
        // clear stale client auth state instead of leaving dead tokens in memory.
        setAccessToken(null);
        setUser(null);
        throw reloginErr;
      }
    },
    [user, login, refreshUserFromMe],
  );

  // Memoized so React's context bailout can actually fire. An inline object
  // literal gives every consumer a new value on every provider render.
  const contextValue = useMemo(
    () => ({ user, isLoading, login, logout, changePassword }),
    [user, isLoading, login, logout, changePassword],
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
