import type { ReactNode } from 'react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { AuthShowcase } from '@/components/auth/auth-showcase';
import { BrandMark } from '@/components/auth/brand-mark';

/**
 * Frame for the signed-out pages (login, signup, code, forgot / reset
 * password): a moving dot picture beside the form, or above it on phones.
 */
export async function AuthShell({ children }: { children: ReactNode }) {
  const t = await getTranslations('AuthShell');

  return (
    <div className="bg-card flex min-h-dvh flex-col p-3 lg:flex-row">
      <AuthShowcase />

      <div className="flex flex-1 flex-col px-4 sm:px-8">
        <header className="flex items-center gap-2.5 pt-6 lg:pt-5">
          <BrandMark />
          <span className="text-foreground font-(family-name:--font-auth) text-xl font-semibold tracking-tight">
            {t('brand')}
          </span>
        </header>

        <main className="mx-auto flex w-full max-w-[25rem] flex-1 items-center py-8">
          {children}
        </main>

        <footer className="text-muted-foreground flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 pb-4 text-center text-[13px]">
          <span>{t('officialApi')}</span>
          <Link
            href="/privacy"
            className="hover:text-foreground underline underline-offset-4"
          >
            {t('privacy')}
          </Link>
          <Link
            href="/terms"
            className="hover:text-foreground underline underline-offset-4"
          >
            {t('terms')}
          </Link>
        </footer>
      </div>
    </div>
  );
}
