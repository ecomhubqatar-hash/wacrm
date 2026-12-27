'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Copy, ExternalLink, Loader2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { MCP_PATH, MCP_SCOPE } from '@/lib/mcp/scope';
import { SettingsPanelHead } from './settings-panel-head';

const CLAUDE_CONNECTORS = 'https://claude.ai/customize/connectors';

interface Connection {
  id: string;
  name: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

const isLive = (c: Connection) =>
  c.scopes.includes(MCP_SCOPE) &&
  !c.revoked_at &&
  // Unused means the person never came back from Claude.
  !!c.last_used_at &&
  Date.parse(c.expires_at) > Date.now();

/**
 * Settings > Connect to Claude: the address, the steps, and what is
 * connected. Only shown to the people who run this install.
 */
export function ClaudeConnector() {
  const t = useTranslations('Settings.claude');
  const format = useFormatter();
  const address = useSyncExternalStore(
    () => () => {},
    () => `${window.location.origin}${MCP_PATH}`,
    () => ''
  );
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [ending, setEnding] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/account/api-keys', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      setConnections(((await res.json()).keys as Connection[]).filter(isLive));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    // The person connects in another tab and comes back.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }

  async function disconnect(id: string) {
    setEnding(id);
    try {
      const res = await fetch(`/api/account/api-keys/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error();
      setConnections((old) => old?.filter((c) => c.id !== id) ?? null);
      toast.success(t('disconnected'));
    } catch {
      toast.error(t('disconnectFailed'));
    } finally {
      setEnding(null);
    }
  }

  const day = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium' });

  return (
    <section className="animate-in fade-in-50 max-w-3xl duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />
      <div className="space-y-6">
        <Card className="gap-0 p-5">
          <ol className="space-y-5 text-sm">
            <Step number={1} title={t('step1')}>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={address}
                  aria-label={t('address')}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button variant="outline" onClick={() => void copy()}>
                  <Copy className="size-4" />
                  {t('copy')}
                </Button>
              </div>
            </Step>
            <Step number={2} title={t('step2')}>
              <p className="text-muted-foreground mb-3">{t('step2Body')}</p>
              <a
                href={CLAUDE_CONNECTORS}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: 'outline' }))}
              >
                <ExternalLink className="size-4" />
                {t('openClaude')}
              </a>
            </Step>
            <Step number={3} title={t('step3')}>
              <p className="text-muted-foreground">{t('step3Body')}</p>
            </Step>
            <Step number={4} title={t('step4')}>
              <ul className="text-muted-foreground list-disc space-y-1 pl-5">
                <li>{t('ask1')}</li>
                <li>{t('ask2')}</li>
                <li>{t('ask3')}</li>
              </ul>
            </Step>
          </ol>
        </Card>

        <div>
          <h3 className="text-foreground mb-2 text-sm font-semibold">
            {t('connected')}
          </h3>
          {failed ? (
            <p className="text-muted-foreground text-sm">{t('loadFailed')}</p>
          ) : !connections ? (
            <Loader2
              className="text-muted-foreground size-5 animate-spin"
              aria-label={t('loading')}
            />
          ) : connections.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('none')}</p>
          ) : (
            <Card className="gap-0 py-0">
              <ul className="divide-border divide-y">
                {connections.map((c) => (
                  <li key={c.id} className="flex items-center gap-4 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-foreground text-sm font-medium">
                        {c.name}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {t('since', { date: day(c.created_at) })}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={ending === c.id}
                      onClick={() => void disconnect(c.id)}
                    >
                      {t('disconnect')}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <p className="text-muted-foreground text-xs leading-relaxed">
          {t('privacy')}
        </p>
      </div>
    </section>
  );
}

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-4">
      <span
        aria-hidden
        className="bg-primary-soft text-primary flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-foreground mb-2 pt-1 font-medium">{title}</p>
        {children}
      </div>
    </li>
  );
}
