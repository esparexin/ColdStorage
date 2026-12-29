'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { AppHeader } from './AppHeader';
import { SidebarNav } from './SidebarNav';
import { FeedbackStates } from '@/components/ui/FeedbackStates';
import { LOADING_LABELS } from '@/components/ui/stateCopy';
import { useAuth } from '@/context/AuthContext';
import { useNumberInputWheel } from '@/hooks/useNumberInputWheel';
import styles from './ResponsiveShell.module.css';

const LoginScreen = dynamic(() => import('./LoginScreen').then((m) => m.LoginScreen), { ssr: false });
const ChangePasswordModal = dynamic(() => import('@/components/auth/ChangePasswordModal').then((m) => m.ChangePasswordModal), { ssr: false });

interface ResponsiveShellProps {
  children: React.ReactNode;
}

/**
 * ResponsiveShell — responsive application layout with loading gate.
 *
 * While AuthContext.isLoading is true (bootstrap not yet resolved),
 * renders a full-page loading spinner. Child routes are NOT mounted.
 * This prevents any protected API requests from executing before the
 * access token is available.
 */
export function ResponsiveShell({ children }: ResponsiveShellProps) {
  useNumberInputWheel();
  const { isLoading, user, login } = useAuth();
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [authLoadingLabel, setAuthLoadingLabel] = useState<string>(LOADING_LABELS.auth);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && localStorage.getItem('coldstorage_sidebar_collapsed') === 'true') {
        setIsCollapsed(true);
      }
    } catch { /* ignore */ }
  }, []);

  const closeMobileNav = useCallback(() => setMobileNavOpen(false), []);
  const toggleMobileNav = useCallback(() => setMobileNavOpen((prev) => !prev), []);
  const toggleCollapse = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem('coldstorage_sidebar_collapsed', String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!isLoading && !user && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      const returnUrl = window.location.pathname + window.location.search;
      router.replace(`/login?returnUrl=${encodeURIComponent(returnUrl)}`);
    }
  }, [isLoading, user, router]);

  useEffect(() => {
    if (!isLoading) {
      setAuthLoadingLabel(LOADING_LABELS.auth);
      return;
    }
    const timer = setTimeout(() => {
      setAuthLoadingLabel(LOADING_LABELS.authServerWaking);
    }, 4000);
    return () => clearTimeout(timer);
  }, [isLoading]);

  if (isLoading) {
    return <FeedbackStates.Loading fullPage label={authLoadingLabel} />;
  }

  if (!user) {
    return <LoginScreen login={login} />;
  }

  return (
    <div className={styles.shell}>
      <SidebarNav
        isOpen={mobileNavOpen}
        onClose={closeMobileNav}
        isCollapsed={isCollapsed}
        onToggleCollapse={toggleCollapse}
      />
      <div className={`${styles.main} ${isCollapsed ? styles.mainCollapsed : ''}`}>
        <AppHeader
          isMobileNavOpen={mobileNavOpen}
          onToggleMobileNav={toggleMobileNav}
          isCollapsed={isCollapsed}
        />
        <main className={styles.content} id="main-content">
          {children}
        </main>
      </div>
      {user.mustChangePassword && <ChangePasswordModal isOpen={true} />}
    </div>
  );
}
