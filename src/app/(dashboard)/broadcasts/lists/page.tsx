'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowUpDown,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Loader2,
  MoreVertical,
  PanelRight,
  Plus,
  Search,
  Send,
  Upload,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { AddMembersDialog } from '@/components/broadcast-lists/add-members-dialog';
import { ImportDialog, SAMPLE_FILE } from '@/components/broadcast-lists/import-dialog';
import { SentBroadcast } from '@/components/broadcast-lists/sent-broadcast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { GatedButton } from '@/components/ui/gated-button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import {
  createBroadcastList,
  deleteBroadcastList,
  DuplicateListNameError,
  fetchBroadcastLists,
  fetchListMembers,
  removeListMember,
  renameBroadcastList,
  type ListMember,
} from '@/lib/broadcast-lists/store';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { recallView, rememberView, useRememberView } from '@/lib/view-cache';
import type { Broadcast, BroadcastList, MessageTemplate } from '@/types';

type SortKey = 'newest' | 'oldest' | 'name' | 'members';
const SORTS: SortKey[] = ['newest', 'oldest', 'name', 'members'];
/** While a broadcast is still going out, keep its numbers fresh. */
const POLL_MS = 5_000;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

// `useSearchParams` needs a Suspense boundary for the production build.
export default function BroadcastListsPage() {
  return (
    <Suspense fallback={null}>
      <BroadcastLists />
    </Suspense>
  );
}

function BroadcastLists() {
  const t = useTranslations('BroadcastLists');
  const tGate = useTranslations('GatedButton');
  const locale = useLocale();
  const router = useRouter();
  const openId = useSearchParams().get('list');
  const canEdit = useCan('send-messages');

  const [lists, setLists] = useState<BroadcastList[] | null>(
    () => recallView<BroadcastList[]>('broadcast-lists') ?? null,
  );
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('newest');
  const [importing, setImporting] = useState<'file' | 'paste' | null>(null);
  const [naming, setNaming] = useState<BroadcastList | 'new' | null>(null);
  const [deleting, setDeleting] = useState<BroadcastList | null>(null);
  const [version, setVersion] = useState(0);

  useRememberView('broadcast-lists', lists ?? undefined);

  const reload = useCallback(async () => {
    try {
      setLists(await fetchBroadcastLists(createClient()));
      setFailed(false);
    } catch (err) {
      console.error('[broadcast-lists] loading failed:', err);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is only set after the fetch
    void reload();
  }, [reload]);

  /** Members or lists changed: refresh the counts and the open list. */
  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    void reload();
  }, [reload]);

  const open = (id: string | null) =>
    router.replace(id ? `/broadcasts/lists?list=${id}` : '/broadcasts/lists', { scroll: false });

  const active = lists?.find((l) => l.id === openId) ?? null;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = (lists ?? []).filter((l) => l.name.toLowerCase().includes(q));
    const by: Record<SortKey, (a: BroadcastList, b: BroadcastList) => number> = {
      newest: (a, b) => b.created_at.localeCompare(a.created_at),
      oldest: (a, b) => a.created_at.localeCompare(b.created_at),
      name: (a, b) => a.name.localeCompare(b.name, locale),
      members: (a, b) => b.member_count - a.member_count,
    };
    return rows.sort(by[sort]);
  }, [lists, query, sort, locale]);

  const gate = { canAct: canEdit, gateReason: tGate('reasons.createBroadcasts') };

  return (
    <div className="-m-4 flex h-[calc(100dvh-3.5rem)] overflow-hidden sm:-m-6">
      <section
        aria-label={t('title')}
        className={cn(
          'border-border bg-card w-full shrink-0 flex-col border-r md:flex md:w-80 xl:w-96',
          active ? 'hidden' : 'flex',
        )}
      >
        <header className="border-border flex h-14 shrink-0 items-center justify-between border-b pr-2 pl-4">
          <h1 className="text-foreground text-base font-semibold">{t('title')}</h1>
          <div className="flex">
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t('sortLabel')}
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex size-9 items-center justify-center rounded-lg outline-none focus-visible:ring-2"
              >
                <ArrowUpDown className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                {SORTS.map((key) => (
                  <DropdownMenuItem
                    key={key}
                    onClick={() => setSort(key)}
                    className={cn(sort === key && 'text-primary font-medium')}
                  >
                    {t(`sort.${key}`)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <div className="border-border shrink-0 space-y-3 border-b p-3">
          <div className="relative">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search')}
              aria-label={t('search')}
              className="h-10 pl-9"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <ImportTile
              icon={FileSpreadsheet}
              label={t('excelImport')}
              disabled={!canEdit}
              onClick={() => setImporting('file')}
            />
            <a
              href={SAMPLE_FILE}
              download
              className="border-border text-foreground hover:bg-muted/60 focus-visible:ring-ring flex flex-col items-center gap-1.5 rounded-lg border px-1 py-2.5 text-center text-xs font-medium outline-none focus-visible:ring-2"
            >
              <Download className="text-muted-foreground size-5" aria-hidden />
              {t('sampleFile')}
            </a>
            <ImportTile
              icon={ClipboardPaste}
              label={t('quickImport')}
              disabled={!canEdit}
              onClick={() => setImporting('paste')}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {failed && lists === null ? (
            <div className="p-6 text-center">
              <p className="text-muted-foreground text-sm">{t('loadFailed')}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void reload()}>
                {t('retry')}
              </Button>
            </div>
          ) : lists === null ? (
            <Loader2 className="text-primary mx-auto mt-10 size-5 animate-spin" />
          ) : shown.length === 0 ? (
            <p className="text-muted-foreground p-6 text-center text-sm">
              {lists.length === 0 ? t('empty') : t('noMatch')}
            </p>
          ) : (
            <ul className="divide-border divide-y">
              {shown.map((list) => (
                <li
                  key={list.id}
                  className={cn(
                    'flex items-center pr-2',
                    list.id === openId ? 'bg-primary-soft' : 'hover:bg-muted/50',
                  )}
                >
                  <button
                    type="button"
                    aria-current={list.id === openId ? 'true' : undefined}
                    onClick={() => open(list.id)}
                    className="focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
                  >
                    <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-full">
                      <UsersRound className="size-5" aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span dir="auto" className="text-foreground block truncate text-sm font-medium">
                        {list.name}
                      </span>
                      <span className="text-muted-foreground block text-xs">
                        {t('members', { count: list.member_count })}
                      </span>
                    </span>
                  </button>
                  {canEdit && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={t('listMenu', { name: list.name })}
                        className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex size-9 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-2"
                      >
                        <MoreVertical className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setNaming(list)}>
                          {t('rename')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => setDeleting(list)}
                        >
                          {t('delete')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="border-border shrink-0 border-t p-3 [&_span]:w-full">
          <GatedButton {...gate} className="h-10 w-full" onClick={() => setNaming('new')}>
            <Plus className="size-4" />
            {t('newList')}
          </GatedButton>
        </footer>
      </section>

      {active ? (
        <OpenList
          key={active.id}
          list={active}
          version={version}
          canEdit={canEdit}
          onBack={() => open(null)}
          onImport={() => setImporting('file')}
          onChanged={changed}
        />
      ) : (
        <div className="bg-background hidden min-w-0 flex-1 flex-col items-center justify-center bg-[url('/inbox-doodle.svg')] bg-repeat p-6 text-center md:flex">
          <span className="bg-primary/10 text-primary flex size-14 items-center justify-center rounded-full">
            <UsersRound className="size-6" aria-hidden />
          </span>
          <p className="text-foreground mt-4 font-semibold">{t('pickTitle')}</p>
          <p className="text-muted-foreground mt-1 max-w-xs text-sm">{t('pickHint')}</p>
        </div>
      )}

      <ImportDialog
        open={importing !== null}
        onOpenChange={(next) => !next && setImporting(null)}
        paste={importing === 'paste'}
        listName={active?.name ?? ''}
        listNames={(lists ?? []).map((l) => l.name)}
        onImported={(outcome) => {
          changed();
          if (outcome.lists[0]) open(outcome.lists[0].id);
        }}
      />
      <NameDialog
        key={naming === null ? 'closed' : naming === 'new' ? 'new' : naming.id}
        target={naming}
        onClose={() => setNaming(null)}
        onSaved={(created) => {
          setNaming(null);
          if (created) {
            setLists((prev) => [created, ...(prev ?? [])]);
            open(created.id);
          }
          void reload();
        }}
      />
      <DeleteDialog
        list={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(id) => {
          setDeleting(null);
          setLists((prev) => prev?.filter((l) => l.id !== id) ?? null);
          if (openId === id) open(null);
        }}
      />
    </div>
  );
}

function ImportTile({
  icon: Icon,
  label,
  disabled,
  onClick,
}: {
  icon: typeof Upload;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="border-border text-foreground hover:bg-muted/60 focus-visible:ring-ring flex flex-col items-center gap-1.5 rounded-lg border px-1 py-2.5 text-center text-xs font-medium outline-none focus-visible:ring-2 disabled:opacity-50"
    >
      <Icon className="text-primary size-5" aria-hidden />
      {label}
    </button>
  );
}

function OpenList({
  list,
  version,
  canEdit,
  onBack,
  onImport,
  onChanged,
}: {
  list: BroadcastList;
  version: number;
  canEdit: boolean;
  onBack: () => void;
  onImport: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations('BroadcastLists');
  const tGate = useTranslations('GatedButton');
  const locale = useLocale();
  const router = useRouter();
  const cacheKey = `broadcast-list:${list.id}`;
  const cached = recallView<{ sent: Broadcast[]; members: ListMember[] }>(cacheKey);
  const [sent, setSent] = useState<Broadcast[] | null>(cached?.sent ?? null);
  const [members, setMembers] = useState<ListMember[] | null>(cached?.members ?? null);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [failed, setFailed] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const fetchSent = useCallback(async () => {
    const { data, error } = await createClient()
      .from('broadcasts')
      .select('*')
      .eq('list_id', list.id)
      .neq('status', 'draft')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Broadcast[]).reverse();
  }, [list.id]);

  useEffect(() => {
    let cancelled = false;
    const db = createClient();
    Promise.all([fetchSent(), fetchListMembers(db, list.id)])
      .then(([sentRows, memberRows]) => {
        if (cancelled) return;
        setSent(sentRows);
        setMembers(memberRows);
        setFailed(false);
        rememberView(cacheKey, { sent: sentRows, members: memberRows });
      })
      .catch((err) => {
        console.error('[broadcast-lists] opening the list failed:', err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, list.id, fetchSent, version]);

  useEffect(() => {
    void createClient()
      .from('message_templates')
      .select('*')
      .then(({ data }) => setTemplates((data as MessageTemplate[]) ?? []));
  }, []);

  const sending = sent?.some((b) => b.status === 'sending') ?? false;
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchSent().then(setSent).catch(() => {});
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [sending, fetchSent]);

  // Newest message is at the bottom, as in a chat.
  const sentCount = sent?.length ?? 0;
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [sentCount]);

  const memberIds = useMemo(() => new Set((members ?? []).map((m) => m.id)), [members]);
  const count = members?.length ?? list.member_count;

  async function remove(member: ListMember) {
    try {
      await removeListMember(createClient(), list.id, member.id);
      setMembers((prev) => prev?.filter((m) => m.id !== member.id) ?? null);
      onChanged();
    } catch (err) {
      toast.error(t('removeFailed', { error: message(err) }));
    }
  }

  const panel = (
    <MembersPanel
      members={members}
      canEdit={canEdit}
      onAdd={() => setAdding(true)}
      onRemove={(m) => void remove(m)}
    />
  );
  const template = (b: Broadcast) =>
    templates.find((x) => x.name === b.template_name && x.language === b.template_language) ??
    templates.find((x) => x.name === b.template_name);

  let lastDay = '';
  return (
    <>
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="border-border bg-card flex h-14 shrink-0 items-center gap-3 border-b px-3 sm:px-4">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('back')}
            className="text-muted-foreground hover:text-foreground flex size-9 items-center justify-center md:hidden"
          >
            <ArrowLeft className="size-5" />
          </button>
          <span className="bg-primary/10 text-primary hidden size-9 shrink-0 items-center justify-center rounded-full sm:flex">
            <UsersRound className="size-4.5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 dir="auto" className="text-foreground truncate text-sm font-semibold">
              {list.name}
            </h2>
            <p className="text-muted-foreground text-xs">{t('members', { count })}</p>
          </div>
          <Button variant="outline" size="sm" onClick={onImport} disabled={!canEdit}>
            <Upload className="size-4" />
            <span className="hidden sm:inline">{t('importButton')}</span>
            <span className="sr-only sm:hidden">{t('importButton')}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="xl:hidden"
            onClick={() => setMembersOpen(true)}
          >
            <PanelRight className="size-4" />
            <span className="hidden sm:inline">{t('showMembers')}</span>
            <span className="sr-only sm:hidden">{t('showMembers')}</span>
          </Button>
        </header>

        <div className="bg-background min-h-0 flex-1 space-y-4 overflow-y-auto bg-[url('/inbox-doodle.svg')] bg-repeat p-4">
          {failed && sent === null ? (
            <p className="text-muted-foreground pt-10 text-center text-sm">{t('loadFailed')}</p>
          ) : sent === null ? (
            <Loader2 className="text-primary mx-auto mt-10 size-5 animate-spin" />
          ) : sent.length === 0 ? (
            <div className="border-border bg-card mx-auto mt-10 max-w-sm rounded-xl border p-6 text-center">
              <p className="text-foreground font-medium">
                {count === 0 ? t('noMembersTitle') : t('nothingSentTitle')}
              </p>
              <p className="text-muted-foreground mt-1 text-sm">
                {count === 0 ? t('noMembersHint') : t('nothingSentHint')}
              </p>
              {count === 0 && canEdit && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button onClick={onImport}>
                    <FileSpreadsheet className="size-4" />
                    {t('excelImport')}
                  </Button>
                  <Button variant="outline" onClick={() => setAdding(true)}>
                    <UserPlus className="size-4" />
                    {t('addMember')}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            sent.map((b) => {
              const day = new Date(b.created_at).toLocaleDateString(locale, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              });
              const newDay = day !== lastDay;
              lastDay = day;
              return (
                <div key={b.id} className="space-y-4">
                  {newDay && (
                    <p className="bg-muted text-muted-foreground mx-auto w-fit rounded-lg px-3 py-1 text-xs font-medium">
                      {day}
                    </p>
                  )}
                  <SentBroadcast broadcast={b} template={template(b)} />
                </div>
              );
            })
          )}
          <div ref={bottom} />
        </div>

        <footer className="border-border bg-card flex shrink-0 justify-end border-t p-3">
          <GatedButton
            canAct={canEdit}
            gateReason={tGate('reasons.createBroadcasts')}
            disabled={count === 0}
            className="h-10"
            onClick={() => router.push(`/broadcasts/new?list=${list.id}`)}
          >
            <Send className="size-4" />
            {t('sendTemplate')}
          </GatedButton>
        </footer>
      </section>

      <aside className="border-border bg-card hidden w-72 shrink-0 border-l xl:block">{panel}</aside>
      <Sheet open={membersOpen} onOpenChange={setMembersOpen}>
        <SheetContent side="right" className="gap-0 p-0 pt-10 xl:hidden">
          <SheetTitle className="sr-only">{t('showMembers')}</SheetTitle>
          {panel}
        </SheetContent>
      </Sheet>
      <AddMembersDialog
        open={adding}
        onOpenChange={setAdding}
        list={list}
        memberIds={memberIds}
        onAdded={onChanged}
      />
    </>
  );
}

const MEMBERS_SHOWN = 300;

function MembersPanel({
  members,
  canEdit,
  onAdd,
  onRemove,
}: {
  members: ListMember[] | null;
  canEdit: boolean;
  onAdd: () => void;
  onRemove: (member: ListMember) => void;
}) {
  const t = useTranslations('BroadcastLists');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const shown = (members ?? []).filter(
    (m) =>
      !q ||
      m.name?.toLowerCase().includes(q) ||
      (digits.length > 0 && m.phone.replace(/\D/g, '').includes(digits)),
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-border relative flex h-14 shrink-0 items-center border-b px-3">
        <Search className="text-muted-foreground pointer-events-none absolute left-6 size-4" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchMembers')}
          aria-label={t('searchMembers')}
          className="h-9 pl-9"
        />
      </div>
      <ul className="divide-border min-h-0 flex-1 divide-y overflow-y-auto">
        {members === null && (
          <li className="flex justify-center py-8">
            <Loader2 className="text-primary size-5 animate-spin" />
          </li>
        )}
        {members !== null && shown.length === 0 && (
          <li className="text-muted-foreground p-6 text-center text-sm">
            {members.length === 0 ? t('noMembersTitle') : t('noMatch')}
          </li>
        )}
        {shown.slice(0, MEMBERS_SHOWN).map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-2.5 pr-2 pl-4">
            <span className="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-medium">
              {(m.name || m.phone.replace(/\D/g, '')).charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span dir="auto" className="text-foreground block truncate text-sm font-medium">
                {m.name || m.phone}
              </span>
              <span className="text-muted-foreground block text-xs tabular-nums">
                {m.phone}
                {m.opted_out_at && <span className="text-destructive"> · {t('optedOut')}</span>}
              </span>
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={() => onRemove(m)}
                aria-label={t('removeMember', { name: m.name || m.phone })}
                title={t('removeMember', { name: m.name || m.phone })}
                className="text-muted-foreground hover:bg-muted hover:text-destructive focus-visible:ring-ring flex size-8 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-2"
              >
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
        {shown.length > MEMBERS_SHOWN && (
          <li className="text-muted-foreground px-4 py-3 text-xs">
            {t('moreMembers', { count: shown.length - MEMBERS_SHOWN })}
          </li>
        )}
      </ul>
      {canEdit && (
        <div className="border-border shrink-0 border-t p-3">
          <Button variant="outline" className="h-10 w-full" onClick={onAdd}>
            <UserPlus className="size-4" />
            {t('addMember')}
          </Button>
        </div>
      )}
    </div>
  );
}

function NameDialog({
  target,
  onClose,
  onSaved,
}: {
  target: BroadcastList | 'new' | null;
  onClose: () => void;
  onSaved: (created: BroadcastList | null) => void;
}) {
  const t = useTranslations('BroadcastLists');
  const { user, accountId } = useAuth();
  const editing = target !== null && target !== 'new' ? target : null;
  const [name, setName] = useState(editing?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !user || !accountId) return;
    setSaving(true);
    setError(null);
    try {
      const db = createClient();
      if (editing) {
        await renameBroadcastList(db, editing.id, name);
        onSaved(null);
      } else {
        onSaved(await createBroadcastList(db, { accountId, userId: user.id, name }));
      }
    } catch (err) {
      setError(
        err instanceof DuplicateListNameError
          ? t('nameTaken')
          : t('saveFailed', { error: message(err) }),
      );
      setSaving(false);
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{editing ? t('renameTitle') : t('newList')}</DialogTitle>
            <DialogDescription>{t('nameHint')}</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            dir="auto"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label={t('nameLabel')}
            placeholder={t('namePlaceholder')}
            aria-invalid={error ? true : undefined}
          />
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={!name.trim() || saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {editing ? t('save') : t('create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({
  list,
  onClose,
  onDeleted,
}: {
  list: BroadcastList | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const t = useTranslations('BroadcastLists');
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (!list) return;
    setBusy(true);
    try {
      await deleteBroadcastList(createClient(), list.id);
      onDeleted(list.id);
    } catch (err) {
      toast.error(t('deleteFailed', { error: message(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={list !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle dir="auto">{t('deleteTitle', { name: list?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('deleteHint')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t('cancel')}
          </Button>
          <Button variant="destructive" onClick={() => void confirm()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t('delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
