'use client';

/**
 * Settings → Manage channels.
 *
 * One list of every WhatsApp number, Facebook Page and Instagram account
 * with live status, quality and daily limit. Clicking a row opens a side
 * panel with the details, the WhatsApp business profile (what customers
 * see) and which team members can see that channel's chats.
 *
 * Adding / removing channels stays in the WhatsApp and Facebook &
 * Instagram sections; this screen links to them.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { ExternalLink, ImageUp, Loader2, RefreshCw, Plus, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ChannelIcon } from '@/components/inbox/channel-icon';
import { cn } from '@/lib/utils';
import { useBilling } from '@/hooks/use-billing';
import { recallView, useRememberView } from '@/lib/view-cache';
import { BUSINESS_VERTICALS, PROFILE_LIMITS, type BusinessProfile } from '@/lib/channels/meta-channel';
import type { ChannelRow } from '@/app/api/channels/route';
import type { SettingsSection } from './settings-sections';
import { SettingsPanelHead } from './settings-panel-head';

type TypeFilter = 'all' | 'whatsapp' | 'messenger' | 'instagram';
type StatusFilter = 'all' | 'active' | 'disconnected';

interface Member {
  user_id: string;
  full_name: string | null;
  email: string | null;
  account_role: string;
}

/** The list as last shown. */
interface ChannelsView {
  channels: ChannelRow[];
  canManage: boolean;
  members: Member[];
}

const QUALITY: Record<string, { key: string; cls: string }> = {
  GREEN: { key: 'qualityHigh', cls: 'text-emerald-700 dark:text-emerald-400' },
  YELLOW: { key: 'qualityMedium', cls: 'text-amber-700 dark:text-amber-400' },
  RED: { key: 'qualityLow', cls: 'text-red-700 dark:text-red-400' },
};

/** TIER_1K → "1,000", TIER_UNLIMITED → null (caller shows "Unlimited"). */
export function limitPerDay(tier: string | null): number | 'unlimited' | null {
  if (!tier) return null;
  const m = /^TIER_(\d+)(K)?$/i.exec(tier);
  if (m) return Number(m[1]) * (m[2] ? 1000 : 1);
  if (/UNLIMITED/i.test(tier)) return 'unlimited';
  return null;
}

export function ChannelsManager({ onSelect }: { onSelect?: (s: SettingsSection) => void }) {
  const t = useTranslations('Channels');
  const { info: billing } = useBilling();
  const [channels, setChannels] = useState<ChannelRow[] | null>(
    () => recallView<ChannelsView>('settings:channels')?.channels ?? null,
  );
  const [canManage, setCanManage] = useState(
    () => recallView<ChannelsView>('settings:channels')?.canManage ?? false,
  );
  const [adding, setAdding] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [members, setMembers] = useState<Member[]>(
    () => recallView<ChannelsView>('settings:channels')?.members ?? [],
  );
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const view = useMemo<ChannelsView | undefined>(
    () => (channels && !loading && !failed ? { channels, canManage, members } : undefined),
    [channels, canManage, members, loading, failed],
  );
  useRememberView('settings:channels', view);
  const [type, setType] = useState<TypeFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, mem] = await Promise.all([
        fetch('/api/channels', { cache: 'no-store' }),
        fetch('/api/account/members', { cache: 'no-store' }).catch(() => null),
      ]);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || t('loadFailed'));
      setChannels(json.channels);
      setFailed(false);
      setCanManage(!!json.canManage);
      setNeedsMigration(!!json.needsMigration);
      if (mem?.ok) {
        const mj = (await mem.json()) as { members?: Member[] };
        setMembers(mj.members ?? []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('loadFailed'));
      setChannels((prev) => prev ?? []);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c = { all: 0, whatsapp: 0, messenger: 0, instagram: 0 };
    for (const ch of channels ?? []) {
      c.all += 1;
      c[ch.type] += 1;
    }
    return c;
  }, [channels]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (channels ?? []).filter(
      (c) =>
        (type === 'all' || c.type === type) &&
        (status === 'all' || c.status === status) &&
        (!q || c.name.toLowerCase().includes(q) || c.handle.toLowerCase().includes(q)),
    );
  }, [channels, type, status, query]);

  const open = channels?.find((c) => c.id === openId) ?? null;
  const memberName = (id: string) => {
    const m = members.find((x) => x.user_id === id);
    return m?.full_name || m?.email || t('unknownMember');
  };

  return (
    <div>
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
        action={
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => void load()}
              disabled={loading}
              aria-label={t('refresh')}
              title={t('refresh')}
            >
              <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
            </Button>
            {onSelect && (
              <Button onClick={() => setAdding(true)}>
                <Plus className="size-4" />
                {t('newChannel')}
              </Button>
            )}
          </div>
        }
      />

      {needsMigration && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          {t('needsMigration')}
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1">
          {(['all', 'whatsapp', 'messenger', 'instagram'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setType(k)}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm transition-colors',
                type === k
                  ? 'bg-primary-soft font-medium text-primary'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {t(`type_${k}`)} <span className="text-xs opacity-70">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search')}
              className="h-9 w-48 pl-8"
            />
          </div>
          <Select
            items={(['all', 'active', 'disconnected'] as const).map((v) => ({
              value: v,
              label: t(`status_${v}`),
            }))}
            value={status}
            onValueChange={(v) => setStatus(v as StatusFilter)}
          >
            <SelectTrigger className="h-9 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('status_all')}</SelectItem>
              <SelectItem value="active">{t('status_active')}</SelectItem>
              <SelectItem value="disconnected">{t('status_disconnected')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-4 py-2.5 font-medium">{t('colChannel')}</th>
              <th className="px-4 py-2.5 font-medium">{t('colStatus')}</th>
              <th className="px-4 py-2.5 font-medium">{t('colQuality')}</th>
              <th className="px-4 py-2.5 font-medium">{t('colLimit')}</th>
              <th className="px-4 py-2.5 font-medium">{t('colTeam')}</th>
              <th className="px-4 py-2.5 font-medium">{t('colAdded')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && !channels ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                  {channels && channels.length === 0 ? t('empty') : t('noMatch')}
                </td>
              </tr>
            ) : (
              visible.map((c) => {
                const q = c.quality_rating ? QUALITY[c.quality_rating.toUpperCase()] : null;
                const lim = limitPerDay(c.messaging_limit);
                return (
                  <tr
                    key={`${c.kind}:${c.id}`}
                    onClick={() => setOpenId(c.id)}
                    className="cursor-pointer border-b border-border last:border-0 hover:bg-muted/50"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <ChannelIcon channel={c.type} className="size-4" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <span className="truncate">{c.name}</span>
                            {c.is_default && (
                              <Badge variant="outline" className="text-[10px]">
                                {t('default')}
                              </Badge>
                            )}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{c.handle}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={c.status} t={t} />
                    </td>
                    <td className={cn('px-4 py-3', q?.cls ?? 'text-muted-foreground')}>
                      {q ? t(q.key) : '—'}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {lim === 'unlimited'
                        ? t('unlimited')
                        : lim
                          ? t('perDay', { count: lim })
                          : '—'}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {c.member_ids.length === 0
                        ? t('everyone')
                        : t('memberCount', { count: c.member_ids.length })}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {c.created_at ? new Date(c.created_at).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {onSelect && (
        <Dialog open={adding} onOpenChange={setAdding}>
          <DialogContent className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>{t('newChannel')}</DialogTitle>
              <DialogDescription>{t('newChannelDesc')}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['whatsapp', 'whatsapp'],
                  ['messenger', 'social'],
                  ['instagram', 'social'],
                ] as const
              ).map(([kind, target]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onSelect(target)}
                  className="flex items-center gap-3.5 rounded-lg border border-border p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted">
                    <ChannelIcon channel={kind} className="size-5" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-foreground">
                      {t(`type_${kind}`)}
                    </span>
                    <span className="mt-0.5 block text-[13px] text-muted-foreground">
                      {t(`add_${kind}`)}
                    </span>
                    {kind === 'whatsapp' && billing && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {t('numbersUsed', {
                          used: billing.numbers_used,
                          limit: billing.number_limit,
                        })}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}

      <ChannelSheet
        channel={open}
        onClose={() => setOpenId(null)}
        canManage={canManage && !needsMigration}
        members={members}
        memberName={memberName}
        onAccessSaved={(ids) =>
          setChannels((prev) =>
            (prev ?? []).map((c) => (c.id === open?.id ? { ...c, member_ids: ids } : c)),
          )
        }
        t={t}
      />
    </div>
  );
}

function StatusPill({
  status,
  t,
}: {
  status: ChannelRow['status'];
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400',
      )}
    >
      <span
        className={cn('size-1.5 rounded-full', status === 'active' ? 'bg-emerald-500' : 'bg-red-500')}
      />
      {t(`status_${status}`)}
    </span>
  );
}

function ChannelSheet({
  channel,
  onClose,
  canManage,
  members,
  memberName,
  onAccessSaved,
  t,
}: {
  channel: ChannelRow | null;
  onClose: () => void;
  canManage: boolean;
  members: Member[];
  memberName: (id: string) => string;
  onAccessSaved: (ids: string[]) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <Sheet open={!!channel} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        {channel && (
          <>
            <SheetHeader className="border-b border-border px-5 py-4">
              <SheetTitle className="flex items-center gap-2">
                <ChannelIcon channel={channel.type} className="size-4" />
                {channel.name}
              </SheetTitle>
              <SheetDescription>{channel.handle}</SheetDescription>
            </SheetHeader>
            <Tabs defaultValue="details" className="flex min-h-0 flex-1 flex-col">
              <TabsList className="mx-5 mt-3">
                <TabsTrigger value="details">{t('tabDetails')}</TabsTrigger>
                {channel.type === 'whatsapp' && (
                  <TabsTrigger value="profile">{t('tabProfile')}</TabsTrigger>
                )}
                <TabsTrigger value="team">{t('tabTeam')}</TabsTrigger>
              </TabsList>
              <div className="flex-1 overflow-y-auto px-5 py-4">
                <TabsContent value="details">
                  <Details channel={channel} memberName={memberName} t={t} />
                </TabsContent>
                {channel.type === 'whatsapp' && (
                  <TabsContent value="profile">
                    <ProfileEditor channelId={channel.id} canManage={canManage} t={t} />
                  </TabsContent>
                )}
                <TabsContent value="team">
                  <TeamAccess
                    channel={channel}
                    members={members}
                    canManage={canManage}
                    onSaved={onAccessSaved}
                    t={t}
                  />
                </TabsContent>
              </div>
            </Tabs>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 border-b border-border py-2.5 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-foreground">{children}</span>
    </div>
  );
}

function Details({
  channel,
  memberName,
  t,
}: {
  channel: ChannelRow;
  memberName: (id: string) => string;
  t: ReturnType<typeof useTranslations>;
}) {
  const q = channel.quality_rating ? QUALITY[channel.quality_rating.toUpperCase()] : null;
  const lim = limitPerDay(channel.messaging_limit);
  return (
    <div>
      <Row label={t('colStatus')}>
        <StatusPill status={channel.status} t={t} />
        {channel.status_detail && (
          <span className="mt-1 block text-xs text-muted-foreground">{channel.status_detail}</span>
        )}
      </Row>
      <Row label={t('colChannel')}>{t(`type_${channel.type}`)}</Row>
      {channel.type === 'whatsapp' && (
        <>
          <Row label={t('colQuality')}>
            <span className={q?.cls}>{q ? t(q.key) : '—'}</span>
          </Row>
          <Row label={t('colLimit')}>
            {lim === 'unlimited' ? t('unlimited') : lim ? t('perDay', { count: lim }) : '—'}
          </Row>
          <Row label={t('nameStatus')}>{channel.name_status ? t.has(`nameStatus_${channel.name_status}`) ? t(`nameStatus_${channel.name_status}`) : channel.name_status : '—'}</Row>
          <Row label={t('phoneNumberId')}>
            <code className="text-xs">{channel.phone_number_id}</code>
          </Row>
          <Row label={t('wabaId')}>
            <code className="text-xs">{channel.waba_id ?? '—'}</code>
          </Row>
        </>
      )}
      <Row label={t('colTeam')}>
        {channel.member_ids.length === 0
          ? t('everyone')
          : channel.member_ids.map(memberName).join(', ')}
      </Row>
      <Row label={t('colAdded')}>
        {channel.created_at ? new Date(channel.created_at).toLocaleString() : '—'}
      </Row>
      {channel.type === 'whatsapp' && channel.waba_id && (
        <a
          href={`https://business.facebook.com/wa/manage/phone-numbers/?waba_id=${encodeURIComponent(channel.waba_id)}`}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
        >
          {t('openInMeta')}
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  );
}

const EMPTY_PROFILE: BusinessProfile = {
  about: '',
  description: '',
  address: '',
  email: '',
  websites: [],
  vertical: '',
  profile_picture_url: null,
};

function ProfileEditor({
  channelId,
  canManage,
  t,
}: {
  channelId: string;
  canManage: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [draft, setDraft] = useState<BusinessProfile>(EMPTY_PROFILE);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setProfile(null);
    setError(null);
    fetch(`/api/channels/whatsapp/${channelId}/profile`, { cache: 'no-store' })
      .then(async (r) => {
        const json = await r.json();
        if (cancelled) return;
        if (!r.ok) throw new Error(json.error || t('profileLoadFailed'));
        setProfile(json.profile);
        setDraft(json.profile);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [channelId, t]);

  const explain = (code: string) =>
    t.has(`profileErrors.${code}`) ? t(`profileErrors.${code}`) : code;

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/channels/whatsapp/${channelId}/profile`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          about: draft.about,
          description: draft.description,
          address: draft.address,
          email: draft.email,
          websites: draft.websites.filter((w) => w.trim()),
          vertical: draft.vertical,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(explain(json.error));
      setProfile(json.profile);
      setDraft(json.profile);
      toast.success(t('profileSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('profileSaveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function uploadPhoto(file: File) {
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch(`/api/channels/whatsapp/${channelId}/photo`, { method: 'POST', body });
      const json = await res.json();
      if (!res.ok) throw new Error(explain(json.error));
      setProfile(json.profile);
      setDraft((d) => ({ ...d, profile_picture_url: json.profile.profile_picture_url }));
      toast.success(t('photoSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('profileSaveFailed'));
    } finally {
      setUploading(false);
    }
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!profile) return <Loader2 className="mx-auto mt-6 h-5 w-5 animate-spin text-muted-foreground" />;

  const sites = [draft.websites[0] ?? '', draft.websites[1] ?? ''];
  const dirty = JSON.stringify({ ...draft, profile_picture_url: null }) !==
    JSON.stringify({ ...profile, profile_picture_url: null });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground">{t('profileHelp')}</p>
      <div className="flex items-center gap-3">
        {draft.profile_picture_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={draft.profile_picture_url}
            alt=""
            className="size-16 rounded-full border border-border object-cover"
          />
        ) : (
          <div className="size-16 rounded-full border border-dashed border-border bg-muted" />
        )}
        {canManage && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadPhoto(f);
                e.target.value = '';
              }}
            />
            <Button variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageUp className="h-3.5 w-3.5" />}
              {t('changePhoto')}
            </Button>
          </>
        )}
      </div>

      <Field label={t('about')} hint={`${draft.about.length}/${PROFILE_LIMITS.about}`}>
        <Input
          value={draft.about}
          maxLength={PROFILE_LIMITS.about}
          disabled={!canManage}
          onChange={(e) => setDraft({ ...draft, about: e.target.value })}
        />
      </Field>
      <Field label={t('businessDescription')} hint={`${draft.description.length}/${PROFILE_LIMITS.description}`}>
        <Textarea
          value={draft.description}
          maxLength={PROFILE_LIMITS.description}
          rows={4}
          disabled={!canManage}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
      </Field>
      <Field label={t('category')}>
        <Select
          value={draft.vertical || undefined}
          onValueChange={(v) => setDraft({ ...draft, vertical: String(v) })}
          disabled={!canManage}
        >
          <SelectTrigger>
            <SelectValue placeholder={t('pickCategory')} />
          </SelectTrigger>
          <SelectContent>
            {BUSINESS_VERTICALS.map((v) => (
              <SelectItem key={v} value={v}>
                {t(`vertical.${v}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label={t('address')}>
        <Input
          value={draft.address}
          maxLength={PROFILE_LIMITS.address}
          disabled={!canManage}
          onChange={(e) => setDraft({ ...draft, address: e.target.value })}
        />
      </Field>
      <Field label={t('email')}>
        <Input
          type="email"
          value={draft.email}
          maxLength={PROFILE_LIMITS.email}
          disabled={!canManage}
          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
        />
      </Field>
      <Field label={t('websites')}>
        <div className="flex flex-col gap-2">
          {sites.map((w, i) => (
            <Input
              key={i}
              value={w}
              placeholder="https://"
              disabled={!canManage}
              onChange={(e) => {
                const next = [...sites];
                next[i] = e.target.value;
                setDraft({ ...draft, websites: next });
              }}
            />
          ))}
        </div>
      </Field>
      {canManage ? (
        <div className="flex justify-end">
          <Button onClick={() => void save()} disabled={saving || !dirty}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('saveProfile')}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t('adminsOnly')}</p>
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        {hint && <span>{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function TeamAccess({
  channel,
  members,
  canManage,
  onSaved,
  t,
}: {
  channel: ChannelRow;
  members: Member[];
  canManage: boolean;
  onSaved: (ids: string[]) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const [limited, setLimited] = useState(channel.member_ids.length > 0);
  const [picked, setPicked] = useState<string[]>(channel.member_ids);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLimited(channel.member_ids.length > 0);
    setPicked(channel.member_ids);
  }, [channel.id, channel.member_ids]);

  const regular = members.filter((m) => m.account_role === 'agent' || m.account_role === 'viewer');

  async function save() {
    const ids = limited ? picked : [];
    if (limited && ids.length === 0) {
      toast.error(t('pickAtLeastOne'));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/channels/access', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel_kind: channel.kind, channel_id: channel.id, user_ids: ids }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || t('accessSaveFailed'));
      onSaved(json.user_ids);
      toast.success(t('accessSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('accessSaveFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground">{t('teamHelp')}</p>
      <div className="flex flex-col gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="radio"
            checked={!limited}
            disabled={!canManage}
            onChange={() => setLimited(false)}
            className="accent-[var(--primary)]"
          />
          {t('accessEveryone')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            checked={limited}
            disabled={!canManage}
            onChange={() => setLimited(true)}
            className="accent-[var(--primary)]"
          />
          {t('accessOnly')}
        </label>
      </div>
      {limited && (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          {regular.length === 0 && <p className="text-xs text-muted-foreground">{t('noAgents')}</p>}
          {regular.map((m) => (
            <label key={m.user_id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={picked.includes(m.user_id)}
                disabled={!canManage}
                onCheckedChange={(v) =>
                  setPicked((p) => (v ? [...p, m.user_id] : p.filter((id) => id !== m.user_id)))
                }
              />
              <span>{m.full_name || m.email}</span>
              <span className="text-xs text-muted-foreground">{t(`role_${m.account_role}`)}</span>
            </label>
          ))}
          <p className="text-xs text-muted-foreground">{t('adminsAlwaysSee')}</p>
        </div>
      )}
      {canManage ? (
        <div className="flex justify-end">
          <Button onClick={() => void save()} disabled={saving}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('saveAccess')}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t('adminsOnly')}</p>
      )}
    </div>
  );
}
