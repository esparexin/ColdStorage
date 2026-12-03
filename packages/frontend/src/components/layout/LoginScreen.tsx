'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Banner, type BannerVariant } from '@/components/ui/Banner';
import { LOADING_LABELS, SERVER_MESSAGES } from '@/components/ui/stateCopy';
import { getLastRefreshFailure } from '@/lib/api-client';
import { formatCountdown, LoginApiError } from '@/lib/auth-errors';
import { LOGIN_BACKGROUND_IMAGE_URL, PRODUCT_NAME } from '@/lib/branding';
import { sanitizeReturnUrl } from '@/lib/safe-url';
import styles from './ResponsiveShell.module.css';

interface LoginScreenProps {
  login: (username: string, password: string) => Promise<void>;
}

export function LoginScreen({ login }: LoginScreenProps) {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorVariant, setErrorVariant] = useState<BannerVariant>('error');
  const [lockoutSeconds, setLockoutSeconds] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (lockoutSeconds === null || lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev === null || prev <= 1) {
          setError('Lockout period ended. You can try signing in again.');
          setErrorVariant('info');
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  const isLocked = lockoutSeconds !== null && lockoutSeconds > 0;
  const isServerColdStart = getLastRefreshFailure() === 'timeout';
  const displayError = isLocked
    ? `Too many login attempts. Please wait ${formatCountdown(lockoutSeconds)} before trying again.`
    : error;
  const buttonLabel = isSubmitting
    ? LOADING_LABELS.signingIn
    : isLocked
      ? `Retry in ${formatCountdown(lockoutSeconds)}`
      : 'Sign In';
  const isSessionExpired =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('expired') === 'true';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;
    setError(null);
    setErrorVariant('error');
    setIsSubmitting(true);
    try {
      await login(username, password);
      if (typeof window !== 'undefined') {
        const rawReturnUrl = new URLSearchParams(window.location.search).get('returnUrl');
        router.replace(sanitizeReturnUrl(rawReturnUrl));
      }
    } catch (err: unknown) {
      if (err instanceof LoginApiError && err.isRateLimit && err.retryAfterSeconds) {
        setLockoutSeconds(err.retryAfterSeconds);
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : 'Invalid credentials');
        setErrorVariant('error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className={styles.loginContainer}
      style={{ backgroundImage: `url(${LOGIN_BACKGROUND_IMAGE_URL})` }}
    >
      <div className={styles.loginOverlay} aria-hidden="true" />
      <div className={styles.loginCard}>
        <div className={styles.loginHeader}>
          <h1 className={styles.loginTitle}>{PRODUCT_NAME}</h1>
          <p className={styles.loginSubtitle}>Sign in to access your facility dashboard</p>
        </div>

        {isSessionExpired && !displayError && (
          <Banner variant="info" message="Your session has expired. Please sign in again." id="session-expired-banner" />
        )}
        {isServerColdStart && !isSessionExpired && !displayError && (
          <Banner variant="info" message={SERVER_MESSAGES.serverWakingUp} id="server-cold-start-banner" />
        )}
        {displayError && <Banner variant={isLocked ? 'error' : errorVariant} message={displayError} id="login-error" />}

        <form className={styles.loginForm} onSubmit={handleSubmit}>
          <Input
            id="username"
            name="username"
            type="text"
            label="Username"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              if (!isLocked && error) setError(null);
            }}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck="false"
            required
            disabled={isSubmitting || isLocked}
            placeholder="Enter username"
          />
          <Input
            id="current-password"
            name="password"
            type="password"
            label="Password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (!isLocked && error) setError(null);
            }}
            autoComplete="current-password"
            required
            disabled={isSubmitting || isLocked}
            placeholder="Enter password"
          />
          <Button type="submit" variant="primary" size="lg" disabled={isSubmitting || isLocked} isLoading={isSubmitting}>
            {buttonLabel}
          </Button>
        </form>
      </div>
    </div>
  );
}
