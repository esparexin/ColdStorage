'use client';

import React from 'react';
import { KeyRound, UserCheck } from 'lucide-react';
import type { UserSummary } from '@cold-storage/contracts';
import { Badge } from '@/components/ui';
import styles from '../page.module.css';

export function renderUserFacilities(user: UserSummary, facilityNameMap: Map<string, string>) {
  if (user.role === 'SUPER_ADMIN') {
    return <span className={styles.facilityTag}>Global (All Facilities)</span>;
  }
  if (!user.facilityIds?.length) {
    return (
      <span style={{ color: 'var(--color-danger)', fontSize: 'var(--text-xs)' }}>
        No Facilities Assigned
      </span>
    );
  }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }}>
      {user.facilityIds.map((fId) => (
        <span key={fId} className={styles.facilityTag}>
          {facilityNameMap.get(fId) || fId}
        </span>
      ))}
    </div>
  );
}

export function renderUserSecurity(user: UserSummary) {
  return user.mustChangePassword ? (
    <Badge variant="warning" icon={<KeyRound size={12} aria-hidden="true" />}>
      Force Reset
    </Badge>
  ) : (
    <Badge variant="success" icon={<UserCheck size={12} aria-hidden="true" />}>
      Password Set
    </Badge>
  );
}
