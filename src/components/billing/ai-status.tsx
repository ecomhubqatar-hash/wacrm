'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import type { AiStatusInfo } from '@/app/api/ai/status/route';
import { useBilling } from '@/hooks/use-billing';
import { modelName } from '@/lib/ai/model-name';
import { creditLevel } from '@/lib/platform/plan';
import { cn } from '@/lib/utils';
import { recallView, rememberView } from '@/lib/view-cache';

/**
 * What the AI agent and AI Supervision are doing now, on both pages.
 * Loads again when `refreshKey` changes.
 */
export function AiStatus({ current, refreshKey }: { current: 'agent' | 'supervision'; refreshKey: string }) {
  const t = useTranslations('AiStatus');
  const { info: billing } = useBilling();
  const [status, setStatus] = useState<AiStatusInfo | null>(
    () => recallView<AiStatusInfo>('ai-status') ?? null,
  );

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ai/status', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<AiStatusInfo>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        rememberView('ai-status', data);
        setStatus(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (!status) return null;

  const outOf = (balance: 'agent' | 'pack') => {
    const credits = balance === 'agent' ? billing?.agent_credits : billing?.pack_credits;
    return !!credits && creditLevel(balance, credits) === 'out';
  };
  const agentRuns = status.agent === 'answering' || status.agent === 'suggesting';
  const agentOut = agentRuns && outOf('agent');
  const watching = status.supervision === 'watching';
  const supervisionOut = watching && outOf('pack');

  const rows = [
    {
      key: 'agent' as const,
      href: '/agents',
      on: agentRuns && !agentOut,
      model: status.agent_model,
      text: agentOut ? t('noCredits') : t(`agent.${status.agent}`),
    },
    {
      key: 'supervision' as const,
      href: '/rules',
      on: (watching && !supervisionOut) || status.no_reply_on,
      model: status.supervision_model,
      text: [
        supervisionOut
          ? t('noCredits')
          : t(`supervision.${status.supervision}`, { count: status.rules_on }),
        status.no_reply_on && t('noReplyOn'),
      ]
        .filter(Boolean)
        .join(' '),
    },
  ];

  return (
    <section
      aria-label={t('title')}
      className="mt-6 max-w-4xl rounded-lg border border-border bg-card text-sm"
    >
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
            <span
              className={cn(
                'w-10 rounded py-0.5 text-center text-xs font-semibold',
                row.on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              {t(row.on ? 'on' : 'off')}
            </span>
            {row.key === current ? (
              <span className="w-32 font-medium text-foreground">{t(`${row.key}.name`)}</span>
            ) : (
              <Link
                href={row.href}
                className="w-32 font-medium text-foreground underline underline-offset-2"
              >
                {t(`${row.key}.name`)}
              </Link>
            )}
            <span className="min-w-0 flex-1 basis-56 text-muted-foreground">{row.text}</span>
            <span className="text-foreground">
              {row.model ? t('model', { model: modelName(row.model) }) : t('noModel')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
