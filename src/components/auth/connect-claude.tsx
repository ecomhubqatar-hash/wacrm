'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { AuthNotice, authButton } from '@/components/auth/auth-card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** What Claude will be able to do, and the person's yes or no. */
export function ConnectClaude({
  query,
  cancelUrl,
}: {
  query: string;
  cancelUrl: string;
}) {
  const t = useTranslations('ConnectClaude');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function allow() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch('/api/oauth/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      if (!res.ok) throw new Error();
      window.location.href = (await res.json()).url;
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <ul className="border-border space-y-3 rounded-xl border p-4 text-[15px]">
        {(['canCustomers', 'canChats', 'canDeals'] as const).map((key) => (
          <li key={key} className="flex gap-3">
            <Check
              className="text-primary mt-0.5 size-5 shrink-0"
              aria-hidden
            />
            {t(key)}
          </li>
        ))}
        <li className="flex gap-3">
          <X
            className="text-muted-foreground mt-0.5 size-5 shrink-0"
            aria-hidden
          />
          {t('cannot')}
        </li>
      </ul>
      <p className="text-muted-foreground text-sm leading-relaxed">
        {t('note')}
      </p>
      {failed && <AuthNotice>{t('failed')}</AuthNotice>}
      <div className="flex flex-col gap-3">
        <Button
          onClick={() => void allow()}
          disabled={busy}
          className={authButton}
        >
          {t(busy ? 'connecting' : 'allow')}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => window.location.assign(cancelUrl)}
          className={cn(authButton, 'font-medium')}
        >
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
