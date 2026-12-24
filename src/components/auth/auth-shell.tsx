import type { ReactNode } from 'react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { CheckCheck, Package } from 'lucide-react';

import { BrandMark } from '@/components/auth/brand-mark';

/**
 * Frame for the signed-out pages (login, signup, code, forgot / reset
 * password). The page is one big chat: the inbox wallpaper behind, the
 * form as the message in the middle (see AuthCard), and on wide screens a
 * short customer exchange around it. That exchange is decorative, so it is
 * hidden from assistive tech.
 */
export async function AuthShell({ children }: { children: ReactNode }) {
  const t = await getTranslations('AuthShell');

  return (
    <div className="auth-wall relative isolate flex min-h-dvh flex-col overflow-hidden">
      <header className="flex items-center gap-2.5 px-5 pt-5 sm:px-10 sm:pt-8">
        <BrandMark />
        <span className="text-foreground font-(family-name:--font-auth) text-xl font-semibold tracking-tight">
          {t('brand')}
        </span>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-8 sm:py-10">
        <div className="relative w-full max-w-[27.5rem]">
          {children}

          <div aria-hidden="true" className="hidden xl:block">
            <Bubble
              side="in"
              time="10:41"
              className="absolute top-6 right-[calc(100%+4.5rem)] w-64 [animation-delay:0.25s]"
            >
              {t('msgCustomer')}
            </Bubble>
            <Bubble
              side="out"
              time="10:42"
              className="absolute top-[42%] left-[calc(100%+4.5rem)] w-64 [animation-delay:1.1s]"
            >
              {t('msgAgent')}
            </Bubble>
            <Bubble
              side="out"
              time="10:42"
              className="absolute top-[calc(42%+6rem)] left-[calc(100%+4.5rem)] w-64 [animation-delay:1.9s]"
            >
              <span className="mb-1.5 flex items-center gap-3">
                <span className="bg-card text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
                  <Package className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{t('orderTitle')}</span>
                  <span className="text-muted-foreground block text-xs">
                    {t('orderMeta')}
                  </span>
                </span>
              </span>
            </Bubble>
            <Bubble
              side="in"
              time="10:44"
              className="absolute right-[calc(100%+4.5rem)] bottom-10 w-56 [animation-delay:2.8s]"
            >
              {t('msgThanks')}
            </Bubble>
          </div>
        </div>
      </main>

      <footer className="text-muted-foreground flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 px-5 pb-6 text-center text-[13px] sm:pb-8">
        <span>{t('officialApi')}</span>
        <span>{t('privateData')}</span>
        <Link
          href="/privacy"
          className="hover:text-foreground underline underline-offset-4"
        >
          {t('privacy')}
        </Link>
      </footer>
    </div>
  );
}

function Bubble({
  side,
  time,
  className,
  children,
}: {
  side: 'in' | 'out';
  time: string;
  className: string;
  children: ReactNode;
}) {
  const out = side === 'out';
  return (
    <div
      className={`auth-bubble text-foreground rounded-2xl px-3.5 py-2.5 text-sm leading-snug ${
        out ? 'auth-bubble-out rounded-tr-none' : 'bg-card rounded-tl-none'
      } ${className}`}
    >
      {children}
      <span className="text-muted-foreground mt-1 flex items-center justify-end gap-1 text-[11px]">
        {time}
        {out && <CheckCheck className="size-3.5 text-sky-500" />}
      </span>
    </div>
  );
}
