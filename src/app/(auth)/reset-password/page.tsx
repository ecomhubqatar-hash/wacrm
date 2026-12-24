'use client';

// ============================================================
// /reset-password — the form the password-reset email leads to.
//
// The emailed link lands on /auth/callback, which exchanges it for a
// session and 303s here. So on arrival the visitor either has a
// recovery session (show the form) or doesn't (the link was spent,
// expired, or opened in a browser without the PKCE verifier cookie —
// say so, with a way to request a new one). Bouncing to /login with
// no explanation was the locked-out experience issue #592 describes.
//
// Not gated by the middleware on purpose: the "expired" state must be
// reachable signed-out, and a signed-in visitor must not be redirected
// away from the very page they need.
// ============================================================

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { MIN_PASSWORD_LENGTH } from '@/lib/auth/password';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  AuthCard,
  AuthField,
  AuthNotice,
  authButton,
} from '@/components/auth/auth-card';
import { Loader2 } from 'lucide-react';

type Status = 'checking' | 'ready' | 'expired' | 'done';

export default function ResetPasswordPage() {
  const t = useTranslations('ResetPasswordPage');
  const supabase = createClient();

  const [status, setStatus] = useState<Status>('checking');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // The callback wrote the session cookies server-side; the browser
    // client reads them here. No user → the link didn't yield a session.
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!cancelled) setStatus(user ? 'ready' : 'expired');
    });
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError(t('passwordsMismatch'));
      return;
    }
    // Same floor as /signup.
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t('passwordTooShort', { min: MIN_PASSWORD_LENGTH }));
      return;
    }

    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);

    if (error) {
      setError(error.message);
      return;
    }
    setStatus('done');
  };

  if (status === 'checking') {
    return (
      <div className="flex w-full items-center justify-center">
        <div className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t('checking')}
        </div>
      </div>
    );
  }

  if (status === 'expired') {
    return (
      <AuthCard title={t('expiredTitle')} description={t('expiredDesc')}>
        <div className="flex flex-col gap-3">
          <Link href="/forgot-password">
            <Button className={authButton}>{t('requestNewLink')}</Button>
          </Link>
          <Link href="/login">
            <Button variant="outline" className={authButton}>
              {t('backToSignIn')}
            </Button>
          </Link>
        </div>
      </AuthCard>
    );
  }

  if (status === 'done') {
    return (
      <AuthCard title={t('successTitle')} description={t('successDesc')}>
        <Button
          className={authButton}
          onClick={() => {
            // Full-page navigation, like /login: the middleware
            // gating /dashboard must see the session cookies on a
            // fresh top-level request, which a soft router.push
            // can race (issue #365).
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full reload so the auth cookies reach the middleware
            window.location.href = '/dashboard';
          }}
        >
          {t('continueToDashboard')}
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t('title')} description={t('desc')}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        {error && <AuthNotice>{error}</AuthNotice>}

        <AuthField
          id="password"
          type="password"
          autoComplete="new-password"
          placeholder={t('passwordPlaceholder', { min: MIN_PASSWORD_LENGTH })}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          label={t('passwordLabel')}
        />

        <AuthField
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          placeholder={t('confirmPasswordPlaceholder')}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          label={t('confirmPasswordLabel')}
        />

        <Button type="submit" disabled={saving} className={authButton}>
          {saving ? t('saving') : t('submit')}
        </Button>
      </form>
    </AuthCard>
  );
}
