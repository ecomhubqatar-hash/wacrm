'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Copy, Loader2, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import { ChannelIcon, CHANNEL_NAMES } from '@/components/inbox/channel-icon';
import { recallView, useRememberView } from '@/lib/view-cache';
import { SettingsPanelHead } from './settings-panel-head';

interface Channel {
  id: string;
  platform: 'messenger' | 'instagram';
  external_id: string;
  page_id: string;
  name: string | null;
  username: string | null;
}

interface PageOption {
  pageId: string;
  pageName: string;
  instagram: { id: string; username: string | null; name: string | null } | null;
}

interface Status {
  channels: Channel[];
  needsMigration: boolean;
  webhookUrl: string;
  verifyToken: string | null;
}

export function SocialChannels() {
  const t = useTranslations('SocialChannels');
  const [status, setStatus] = useState<Status | null>(
    () => recallView<Status>('settings:social') ?? null,
  );
  const [loading, setLoading] = useState(() => !recallView('settings:social'));
  useRememberView('settings:social', status ?? undefined);
  const [token, setToken] = useState('');
  const [pages, setPages] = useState<PageOption[] | null>(null);
  const [includeIg, setIncludeIg] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/social/channels', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || t('loadFailed'));
      setStatus(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/social/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: token, ...body }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || t('requestFailed'));
    return json;
  };

  const findPages = async () => {
    setBusy('find');
    try {
      const json = await post({ action: 'list_pages' });
      setPages(json.pages);
      const defaults: Record<string, boolean> = {};
      for (const p of json.pages as PageOption[]) defaults[p.pageId] = !!p.instagram;
      setIncludeIg(defaults);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('requestFailed'));
    } finally {
      setBusy(null);
    }
  };

  const connect = async (page: PageOption) => {
    setBusy(page.pageId);
    try {
      await post({
        action: 'connect',
        page_id: page.pageId,
        include_instagram: !!includeIg[page.pageId],
      });
      toast.success(t('connectedToast', { name: page.pageName }));
      setPages(null);
      setToken('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('requestFailed'));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (channel: Channel) => {
    setBusy(channel.id);
    try {
      const res = await fetch(`/api/social/channels?id=${encodeURIComponent(channel.id)}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || t('requestFailed'));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('requestFailed'));
    } finally {
      setBusy(null);
    }
  };

  const copy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(() => toast.success(t('copied')));
  };

  if (loading) {
    return (
      <div>
        <SettingsPanelHead title={t('title')} description={t('description')} />
        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  const channels = status?.channels ?? [];

  return (
    <div className="space-y-4">
      <SettingsPanelHead title={t('title')} description={t('description')} />

      {status?.needsMigration ? (
        <Alert>
          <AlertTitle>{t('needsMigrationTitle')}</AlertTitle>
          <AlertDescription>{t('needsMigrationBody')}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('connectedTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {channels.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('none')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {channels.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2.5">
                  <ChannelIcon channel={c.platform} className="size-4" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {c.name || c.external_id}
                      {c.username ? (
                        <span className="ml-1.5 font-normal text-muted-foreground">
                          @{c.username}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">{CHANNEL_NAMES[c.platform]}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy === c.id}
                    onClick={() => void disconnect(c)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    {busy === c.id ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Trash2 className="size-4" />
                    )}
                    <span className="ml-1.5">{t('disconnect')}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('connectTitle')}</CardTitle>
          <CardDescription>{t('connectHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="social-token">{t('tokenLabel')}</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="social-token"
                type="password"
                autoComplete="off"
                placeholder={t('tokenPlaceholder')}
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <Button
                onClick={() => void findPages()}
                disabled={!token.trim() || busy === 'find'}
                className="shrink-0"
              >
                {busy === 'find' ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                {t('findPages')}
              </Button>
            </div>
          </div>

          {pages ? (
            pages.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noPages')}</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {pages.map((p) => (
                  <li key={p.pageId} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <ChannelIcon channel="messenger" className="size-4" />
                        {p.pageName}
                      </p>
                      {p.instagram ? (
                        <label className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Checkbox
                            checked={!!includeIg[p.pageId]}
                            onCheckedChange={(v) =>
                              setIncludeIg((prev) => ({ ...prev, [p.pageId]: v === true }))
                            }
                          />
                          <ChannelIcon channel="instagram" className="size-4" />
                          {t('includeInstagram', {
                            name: p.instagram.username
                              ? `@${p.instagram.username}`
                              : p.instagram.name || p.instagram.id,
                          })}
                        </label>
                      ) : (
                        <p className="text-xs text-muted-foreground">{t('noInstagram')}</p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      onClick={() => void connect(p)}
                      disabled={busy === p.pageId}
                    >
                      {busy === p.pageId ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" />
                      ) : null}
                      {t('connect')}
                    </Button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('webhookTitle')}</CardTitle>
          <CardDescription>{t('webhookHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="space-y-1">
            <Label>{t('callbackUrl')}</Label>
            <div className="flex gap-2">
              <Input readOnly value={status?.webhookUrl ?? ''} className="font-mono text-xs" />
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => copy(status?.webhookUrl ?? '')}
                aria-label={t('copy')}
              >
                <Copy className="size-4" />
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <Label>{t('verifyToken')}</Label>
            {status?.verifyToken ? (
              <div className="flex gap-2">
                <Input readOnly value={status.verifyToken} className="font-mono text-xs" />
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => copy(status.verifyToken ?? '')}
                  aria-label={t('copy')}
                >
                  <Copy className="size-4" />
                </Button>
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">{t('verifyTokenHint')}</p>
          </div>
          <p className="text-xs text-muted-foreground">{t('fields')}</p>
        </CardContent>
      </Card>

      <Alert>
        <AlertTitle>{t('reviewTitle')}</AlertTitle>
        <AlertDescription>{t('reviewNote')}</AlertDescription>
      </Alert>
    </div>
  );
}
