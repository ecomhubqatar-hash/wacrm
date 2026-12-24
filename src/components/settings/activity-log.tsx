'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { SettingsPanelHead } from './settings-panel-head';

const PAGE = 50;

interface Entry {
  id: string;
  user_name: string | null;
  action: string;
  detail: { name?: string; role?: string; count?: number; device?: string; place?: string };
  created_at: string;
}

/** What happened in this workspace and who did it. Written by migration 074. */
export function ActivityLog() {
  const t = useTranslations('Settings.activity');
  const { accountId, accountRole } = useAuth();
  const allowed = accountRole === 'owner' || accountRole === 'admin';
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (from: number) => {
      const { data, error } = await createClient()
        .from('activity_log')
        .select('id, user_name, action, detail, created_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .range(from, from + PAGE);
      if (error) {
        setFailed(true);
        return;
      }
      const rows = data as Entry[];
      setMore(rows.length > PAGE);
      setEntries((old) => [...(from ? (old ?? []) : []), ...rows.slice(0, PAGE)]);
    },
    [accountId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the query
    if (accountId && allowed) void load(0);
  }, [accountId, allowed, load]);

  const describe = ({ action, detail }: Entry) => {
    const key = `actions.${action}` as Parameters<typeof t>[0];
    if (!t.has(key)) return action;
    return t(key, {
      name: detail.name ?? '',
      count: detail.count ?? 0,
      role: detail.role ? t(`roles.${detail.role}` as Parameters<typeof t>[0]) : '',
      device: [detail.device, detail.place].filter(Boolean).join(', '),
    });
  };

  return (
    <section className="max-w-3xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />
      {!allowed ? (
        <p className="text-sm text-muted-foreground">{t('adminsOnly')}</p>
      ) : failed ? (
        <p className="text-sm text-muted-foreground">{t('failed')}</p>
      ) : !entries ? (
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label={t('loading')} />
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          <Card className="gap-0 py-0">
            <ul className="divide-y divide-border">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-col gap-0.5 px-4 py-3 text-sm sm:flex-row sm:items-baseline sm:gap-4"
                >
                  <span className="min-w-0 flex-1 break-words">
                    <span className="font-medium text-foreground">
                      {entry.user_name ?? t('system')}
                    </span>
                    <span className="text-muted-foreground"> · {describe(entry)}</span>
                  </span>
                  <time dateTime={entry.created_at} className="shrink-0 text-xs text-muted-foreground">
                    {new Date(entry.created_at).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                </li>
              ))}
            </ul>
          </Card>
          {more && (
            <Button variant="outline" className="mt-4" onClick={() => void load(entries.length)}>
              {t('more')}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
