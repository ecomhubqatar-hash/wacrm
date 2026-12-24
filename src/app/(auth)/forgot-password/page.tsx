'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  AuthCard,
  AuthField,
  AuthNotice,
  authButton,
} from '@/components/auth/auth-card';
import { ArrowLeft } from 'lucide-react';

export default function ForgotPasswordPage() {
  const t = useTranslations('ForgotPasswordPage');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const supabase = createClient();

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    // The emailed link returns to /auth/callback, which exchanges it
    // for a recovery session and forwards to /reset-password (issue
    // #592). Supabase must allow this origin under Authentication →
    // URL Configuration → Redirect URLs, or it silently falls back to
    // its Site URL; see docs/auth-emails.md.
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/reset-password')}`,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    setSuccess(true);
    setLoading(false);
  };

  if (success) {
    return (
      <AuthCard
        title={t('checkEmailTitle')}
        description={t.rich('checkEmailDesc', {
          email,
          strong: (chunks) => <span className="text-foreground">{chunks}</span>,
        })}
      >
        <Link href="/login">
          <Button variant="outline" className={authButton}>
            {t('backToSignIn')}
          </Button>
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t('title')} description={t('desc')}>
      <form onSubmit={handleReset} className="flex flex-col gap-5">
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

        <Button type="submit" disabled={loading} className={authButton}>
          {loading ? t('sending') : t('sendLink')}
        </Button>
      </form>

      <Link
        href="/login"
        className="text-muted-foreground hover:text-foreground mt-6 flex items-center justify-center gap-2 text-sm"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('backToSignIn')}
      </Link>
    </AuthCard>
  );
}
