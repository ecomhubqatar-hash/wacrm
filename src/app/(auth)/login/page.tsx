'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { safeNextPath } from '@/lib/auth/callback';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  AuthCard,
  AuthField,
  AuthNotice,
  authButton,
  authLink,
} from '@/components/auth/auth-card';

// `useSearchParams` opts the component out of static prerendering
// unless it sits under a Suspense boundary. We split the form into
// a child component so the outer page can prerender the chrome
// (background, card frame) while the form hydrates with the query
// string on the client.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginPageInner />
    </Suspense>
  );
}

function LoginPageInner() {
  const searchParams = useSearchParams();
  // Forwarded from `/join/<token>` when the visitor already has an
  // account. After a successful sign-in we send them to the join
  // page to accept rather than to /dashboard.
  const inviteToken = searchParams.get('invite');
  const t = useTranslations('LoginPage');
  // Set by /auth/callback when an emailed link (confirmation, password
  // reset) could not be turned into a session — see src/lib/auth/callback.ts.
  const linkError = searchParams.get('error');
  const linkErrorMessage =
    linkError === 'link_expired'
      ? t('linkExpired')
      : linkError === 'link_invalid'
        ? t('linkInvalid')
        : searchParams.get('reason') === 'idle'
          ? t('loggedOutIdle')
          : null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const supabase = createClient();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    // Full-page navigation (not router.push) so the browser issues a
    // fresh top-level request that carries the just-written Supabase
    // auth cookies to the middleware gating /dashboard. A soft
    // client-side navigation can reach the protected route before the
    // server observes the new session, so the middleware bounces it
    // back to /login — which looks like the page "just refreshing"
    // instead of signing in (issue #365). Mirrors the deliberate full
    // reload the invite-accept flow already uses in join/[token].
    const destination = inviteToken
      ? `/join/${encodeURIComponent(inviteToken)}`
      : safeNextPath(searchParams.get('next'));
    window.location.href = destination;
  };

  return (
    <AuthCard
      title={inviteToken ? t('titleAccept') : t('titleWelcome')}
      description={inviteToken ? t('descAccept') : t('descWelcome')}
    >
      <form onSubmit={handleLogin} className="flex flex-col gap-5">
        {linkErrorMessage && !error && (
          <AuthNotice tone="warning">{linkErrorMessage}</AuthNotice>
        )}
        {error && <AuthNotice>{error}</AuthNotice>}

        <AuthField
          id="email"
          autoComplete="email"
          type="email"
          placeholder={t('emailPlaceholder')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          label={t('emailLabel')}
        />

        <AuthField
          id="password"
          autoComplete="current-password"
          type="password"
          placeholder={t('passwordPlaceholder')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          label={t('passwordLabel')}
        />
        {/* Below the input so Tab goes email -> password -> link. */}
        <Link
          href="/forgot-password"
          className={`-mt-2 self-end text-sm ${authLink}`}
        >
          {t('forgotPassword')}
        </Link>

        <Button type="submit" disabled={loading} className={authButton}>
          {loading ? t('signingIn') : t('signIn')}
        </Button>
      </form>

      <p className="text-muted-foreground mt-7 text-center text-[15px]">
        {t('noAccount')}{' '}
        <Link
          href={
            inviteToken
              ? `/signup?invite=${encodeURIComponent(inviteToken)}`
              : '/signup'
          }
          className={authLink}
        >
          {t('createAccount')}
        </Link>
      </p>
    </AuthCard>
  );
}
