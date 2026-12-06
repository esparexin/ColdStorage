'use client';

import React, { createContext, useCallback, useContext, useEffect, useState, useMemo } from 'react';
import type { SystemSettings } from '@cold-storage/contracts';
import { useAuth } from './AuthContext';
import { cachedRequestWithAuth, invalidateCache } from '@/lib/api-cache';
import { parseApiResponse } from '@/lib/api-response';
import { useRequestGuard } from '@/hooks/useRequestGuard';

interface SettingsContextValue {
  settings: SystemSettings | null;
  isConfigured: boolean;
  isLoadingSettings: boolean;
  refreshSettings: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const beginRequest = useRequestGuard();
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [isConfigured, setIsConfigured] = useState<boolean>(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState<boolean>(false);

  const userId = user?.userId ?? null;
  const mustChangePassword = Boolean(user?.mustChangePassword);

  const fetchSettings = useCallback(
    async (force = false) => {
      const isCurrent = beginRequest();
      if (!userId || mustChangePassword) {
        setSettings(null);
        setIsConfigured(false);
        setIsLoadingSettings(false);
        return;
      }

      setIsLoadingSettings(true);
      try {
        if (force) {
          invalidateCache('/api/settings');
        }
        const res = await cachedRequestWithAuth('/api/settings', { force });
        if (!isCurrent()) return;
        const parsed = await parseApiResponse<{
          settings?: SystemSettings;
          isConfigured?: boolean;
        }>(res);
        if (!isCurrent()) return;
        if (parsed.ok && parsed.data.settings) {
          setSettings(parsed.data.settings);
          setIsConfigured(Boolean(parsed.data.isConfigured));
        }
      } catch {
        // Non-blocking fallback
      } finally {
        if (isCurrent()) {
          setIsLoadingSettings(false);
        }
      }
    },
    [userId, mustChangePassword, beginRequest],
  );

  const refreshSettings = useCallback(async () => {
    await fetchSettings(true);
  }, [fetchSettings]);

  useEffect(() => {
    void fetchSettings();
    return () => {
      beginRequest();
    };
  }, [fetchSettings, beginRequest]);

  // Memoized: an inline literal re-renders every settings consumer on every
  // provider render, including the header on every route change.
  const contextValue = useMemo(
    () => ({ settings, isConfigured, isLoadingSettings, refreshSettings }),
    [settings, isConfigured, isLoadingSettings, refreshSettings],
  );

  return React.createElement(SettingsContext.Provider, { value: contextValue }, children);
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return ctx;
}
