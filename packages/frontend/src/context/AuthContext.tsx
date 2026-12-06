'use client';

/**
 * AuthContext — owns authenticated user state, bootstrap lifecycle, and login/logout actions.
 * Access token lives exclusively in api-client.ts (browser memory).
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { can, hasPermission, type PermissionKey, type Role, type TokenPayload, type UserSummary } from '@cold-storage/contracts';
import { cachedRequestWithAuth, clearCache } from '@/lib/api-cache';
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

export function canUserPermission(
  sessionUser: Pick<SessionUser, 'permissions' | 'role'> | null | undefined,
  permission: PermissionKey,
): boolean {
  if (!sessionUser) return false;
  if (Array.isArray(sessionUser.permissions)) return hasPermission(sessionUser.permissions, permission);
  return can(sessionUser.role as Role, permission);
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

function redirectToLogin(expired = false): void {
  if (typeof window === 'undefined' || window.location.pathname.startsWith('/login')) {
    return;
  }
  let target = '/login';
  if (expired) {
    const returnUrl = window.location.pathname + window.location.search;
    target = `/login?returnUrl=${encodeURIComponent(returnUrl)}&expired=true`;
  }
  if (typeof window.location?.replace === 'function') {
    window.location.replace(target);
  } else {
    window.location.href = target;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const prewarmAbortRef = useRef<AbortController | null>(null);

  const resetSessionCache = useCallback(() => {
    prewarmAbortRef.current?.abort();
    prewarmAbortRef.current = null;
    clearCache();
  }, []);

  const clearAuthSession = useCallback(() => {
    resetSessionCache();
    setAccessToken(null);
    setUser(null);
  }, [resetSessionCache]);

  const prewarmSessionData = useCallback((sessionUser: SessionUser) => {
    prewarmAbortRef.current?.abort();
    prewarmAbortRef.current = null;
    if (sessionUser.mustChangePassword) return;
    const controller = new AbortController();
    prewarmAbortRef.current = controller;
    void cachedRequestWithAuth('/api/settings', { signal: controller.signal }).catch(() => {});
    if (canUserPermission(sessionUser, 'facility:view')) {
      void cachedRequestWithAuth('/api/facilities', { signal: controller.signal }).catch(() => {});
    }
  }, []);

  useEffect(() => () => { prewarmAbortRef.current?.abort(); prewarmAbortRef.current = null; }, []);

  // Attempt silent refresh on mount; bound overall wait so login gate cannot stall.
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const deadlineTask = new Promise<null>((resolve) => { setTimeout(() => resolve(null), AUTH_BOOTSTRAP_OVERALL_TIMEOUT_MS); });
        const result = await Promise.race([executeSingleFlightRefresh<UserSummary>(), deadlineTask]);
        if (cancelled) return;
        if (result?.user) {
          const mapped = toSessionUser(result.user);
          resetSessionCache();
          prewarmSessionData(mapped);
          setUser(mapped);
        } else {
          clearAuthSession();
        }
      } catch {
        if (!cancelled) clearAuthSession();
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void bootstrap();
    return () => { cancelled = true; };
  }, [clearAuthSession, prewarmSessionData, resetSessionCache]);

  useEffect(() => {
    setOnAuthExpired(() => {
      resetSessionCache();
      setUser(null);
      redirectToLogin(true);
    });
    return () => setOnAuthExpired(null);
  }, [resetSessionCache]);

  const login = useCallback(async (username: string, password: string) => {
    let res: Response;
    try {
      res = await fetchWithTimeout(
        '/api/auth/login',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ username, password }) },
        LOGIN_REQUEST_TIMEOUT_MS,
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new LoginApiError('Connection timed out. Please check your network and try again.', 408);
      }
      throw err;
    }
    const data = await parseLoginResponse<UserSummary>(res);
    resetSessionCache();
    setAccessToken(data.token);
    const mapped = toSessionUser(data.user);
    mapped.mustChangePassword = Boolean(data.mustChangePassword ?? data.user.mustChangePassword);
    prewarmSessionData(mapped);
    setUser(mapped);
  }, [prewarmSessionData, resetSessionCache]);

  const logout = useCallback(async () => {
    resetSessionCache();
    try {
      await requestWithAuth('/api/auth/logout', { method: 'POST' });
    } catch {
      // best-effort logout
    } finally {
      clearAuthSession();
      redirectToLogin(false);
    }
  }, [clearAuthSession, resetSessionCache]);

  const refreshUserFromMe = useCallback(async (): Promise<boolean> => {
    const raw = await fetchMeRaw();
    if (!raw) return false;
    const mapped = toSessionUser(raw);
    prewarmSessionData(mapped);
    setUser(mapped);
    return true;
  }, [prewarmSessionData]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await requestWithAuth('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (!res.ok) {
      const err = (await res.json()) as { error?: string };
      throw new Error(err.error ?? 'Password change failed');
    }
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
      await refreshUserFromMe();
    } catch (reloginErr: unknown) {
      clearAuthSession();
      throw reloginErr;
    }
  }, [clearAuthSession, user, login, refreshUserFromMe]);

  const contextValue = useMemo(
    () => ({ user, isLoading, login, logout, changePassword }),
    [user, isLoading, login, logout, changePassword],
  );

  return React.createElement(AuthContext.Provider, { value: contextValue }, children);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
