'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CreateRole, RoleDefinition, UpdateRole } from '@cold-storage/contracts';
import { fetchCachedJson, invalidateCache } from '@/lib/api-cache';
import { requestApiJson } from '@/lib/api-response';

export function useRolesData(enabled: boolean) {
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchRoles = useCallback(async (force = false) => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCachedJson<{ roles?: RoleDefinition[] }>('/api/roles', { force: force === true });
      setRoles(data.roles ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load roles');
      setRoles([]);
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void fetchRoles();
  }, [fetchRoles]);

  const createRole = useCallback(
    async (input: CreateRole): Promise<RoleDefinition | null> => {
      setSaving(true);
      setActionError(null);
      try {
        const data = await requestApiJson<{ role: RoleDefinition }>('/api/roles', {
          method: 'POST',
          jsonBody: input,
        });
        invalidateCache('/api/roles');
        await fetchRoles(true);
        return data.role;
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : 'Role creation failed');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [fetchRoles],
  );

  const updateRole = useCallback(
    async (id: string, input: UpdateRole): Promise<RoleDefinition | null> => {
      setSaving(true);
      setActionError(null);
      try {
        const data = await requestApiJson<{ role: RoleDefinition }>(`/api/roles/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          jsonBody: input,
        });
        invalidateCache('/api/roles');
        await fetchRoles(true);
        return data.role;
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : 'Role update failed');
        return null;
      } finally {
        setSaving(false);
      }
    },
    [fetchRoles],
  );

  const deleteRole = useCallback(
    async (id: string): Promise<boolean> => {
      setSaving(true);
      setActionError(null);
      try {
        await requestApiJson(`/api/roles/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        invalidateCache('/api/roles');
        await fetchRoles(true);
        return true;
      } catch (err: unknown) {
        setActionError(err instanceof Error ? err.message : 'Role deletion failed');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [fetchRoles],
  );

  return { roles, loading, error, saving, actionError, setActionError, fetchRoles, createRole, updateRole, deleteRole };
}
