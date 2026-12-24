'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { addListMembers, type ListMember } from '@/lib/broadcast-lists/store';
import { createClient } from '@/lib/supabase/client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import type { Tag } from '@/types';

type Candidate = ListMember & { contact_tags: { tag_id: string }[] };

/** Rows drawn at once. Search and tags narrow it down; "select all" covers every match. */
const SHOWN = 200;

interface AddMembersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: { id: string; name: string };
  memberIds: ReadonlySet<string>;
  onAdded: () => void;
}

export function AddMembersDialog({ open, onOpenChange, ...rest }: AddMembersDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover text-popover-foreground flex h-[min(85dvh,40rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        {open && <AddMembersBody {...rest} close={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function AddMembersBody({
  list,
  memberIds,
  onAdded,
  close,
}: Omit<AddMembersDialogProps, 'open' | 'onOpenChange'> & { close: () => void }) {
  const t = useTranslations('BroadcastLists.addMembers');
  const [customers, setCustomers] = useState<Candidate[] | null>(null);
  const [tags, setTags] = useState<Pick<Tag, 'id' | 'name'>[]>([]);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [tagId, setTagId] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const db = createClient();
    fetchAllPages<Candidate>((from, to) =>
      db
        .from('contacts')
        .select('id, name, phone, contact_tags(tag_id)')
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    )
      .then(setCustomers)
      .catch(() => setFailed(true));
    void db
      .from('tags')
      .select('id, name')
      .order('name')
      .then(({ data }) => setTags(data ?? []));
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return (customers ?? []).filter(
      (c) =>
        // Messenger and Instagram chats have no phone to send a template to.
        c.phone &&
        !memberIds.has(c.id) &&
        (!tagId || c.contact_tags.some((ct) => ct.tag_id === tagId)) &&
        (!q ||
          c.name?.toLowerCase().includes(q) ||
          (digits.length > 0 && c.phone.replace(/\D/g, '').includes(digits))),
    );
  }, [customers, memberIds, query, tagId]);

  const allPicked = matches.length > 0 && matches.every((c) => picked.has(c.id));

  function toggle(ids: string[], on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function save() {
    setSaving(true);
    try {
      await addListMembers(createClient(), list.id, [...picked]);
      toast.success(t('added', { count: picked.size, list: list.name }));
      onAdded();
      close();
    } catch (err) {
      toast.error(t('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <DialogHeader className="shrink-0 px-5 pt-4 pr-12">
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription dir="auto">{t('subtitle', { list: list.name })}</DialogDescription>
      </DialogHeader>
      <div className="border-border flex shrink-0 gap-2 border-b px-5 py-3">
        <div className="relative min-w-0 flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="border-input text-foreground placeholder:text-muted-foreground focus-visible:ring-ring h-9 w-full rounded-lg border bg-transparent pr-3 pl-9 text-sm outline-none focus-visible:ring-2"
          />
        </div>
        {tags.length > 0 && (
          <select
            value={tagId}
            onChange={(e) => setTagId(e.target.value)}
            aria-label={t('tag')}
            className="border-input bg-background text-foreground focus-visible:ring-ring h-9 w-32 rounded-lg border px-2 text-sm outline-none focus-visible:ring-2"
          >
            <option value="">{t('anyTag')}</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {failed ? (
          <p className="text-muted-foreground p-6 text-center text-sm">{t('loadFailed')}</p>
        ) : customers === null ? (
          <Loader2 className="text-primary mx-auto mt-10 size-5 animate-spin" />
        ) : matches.length === 0 ? (
          <p className="text-muted-foreground p-6 text-center text-sm">{t('none')}</p>
        ) : (
          <ul>
            <li className="border-border border-b">
              <label className="flex cursor-pointer items-center gap-3 px-5 py-2.5 text-sm font-medium">
                <Checkbox
                  checked={allPicked}
                  onCheckedChange={(on) => toggle(matches.map((c) => c.id), on === true)}
                />
                {t('selectAll', { count: matches.length })}
              </label>
            </li>
            {matches.slice(0, SHOWN).map((c) => (
              <li key={c.id}>
                <label className="hover:bg-muted/50 flex cursor-pointer items-center gap-3 px-5 py-2">
                  <Checkbox
                    checked={picked.has(c.id)}
                    onCheckedChange={(on) => toggle([c.id], on === true)}
                  />
                  <span className="min-w-0">
                    <span dir="auto" className="text-foreground block truncate text-sm">
                      {c.name || c.phone}
                    </span>
                    <span className="text-muted-foreground block text-xs tabular-nums">{c.phone}</span>
                  </span>
                </label>
              </li>
            ))}
            {matches.length > SHOWN && (
              <li className="text-muted-foreground px-5 py-3 text-xs">
                {t('more', { count: matches.length - SHOWN })}
              </li>
            )}
          </ul>
        )}
      </div>

      <div className="border-border flex shrink-0 justify-end gap-2 border-t px-5 py-3">
        <Button variant="outline" onClick={close} disabled={saving}>
          {t('cancel')}
        </Button>
        <Button onClick={() => void save()} disabled={picked.size === 0 || saving}>
          {saving && <Loader2 className="size-4 animate-spin" />}
          {t('add', { count: picked.size })}
        </Button>
      </div>
    </>
  );
}
