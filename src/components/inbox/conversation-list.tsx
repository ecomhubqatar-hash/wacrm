"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CONVERSATION_SELECT,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import type { InboxFilter } from "@/lib/inbox/inbox-filters";
import {
  activeDetailCount,
  applyInboxView,
  countByStatus,
  viewFromFilter,
  type InboxContext,
  type InboxView,
} from "@/lib/inbox/inbox-view";
import { InboxFilterPanel, type FilterOption } from "@/components/inbox/inbox-filter-panel";
import { cn } from "@/lib/utils";
import {
  ChannelIcon,
  CHANNEL_NAMES,
  channelOf,
  type ChannelKind,
} from "@/components/inbox/channel-icon";
import type { Conversation, Tag } from "@/types";
import {
  ArrowUpDown,
  Check,
  ListChecks,
  MoreVertical,
  RadioTower,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/use-can";
import { useLocale, useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

/** One of the account's WhatsApp numbers, as the inbox needs it (migration 061). */
export interface WaNumber {
  id: string;
  label: string | null;
  phone_number_id: string;
  is_default: boolean;
  status: string;
}

// Remembers whether the filter column is shown (device-scoped).
const FILTER_PANEL_STORAGE_KEY = "wacrm:inbox:filter-panel-open";
// Below this the column would squeeze the chat, so it opens as a slide-over.
const FILTER_PANEL_MEDIA_QUERY = "(min-width: 90rem)";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
  /** Connected WhatsApp numbers; named on each row when there are several. */
  numbers?: WaNumber[];
  initialFilter?: InboxFilter;
  initialPlatform?: "all" | ChannelKind;
  /**
   * Deletes the given chats; resolves to true on success. Shown to
   * admins and owners only. Omit to hide the Select button.
   */
  onDeleteConversations?: (ids: string[]) => Promise<boolean>;
}

export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
  numbers = [],
  initialFilter = "all",
  initialPlatform = "all",
  onDeleteConversations,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");
  const canDelete = useCan("delete-messages") && Boolean(onDeleteConversations);
  // Select mode: tick chats, then delete them together (admins only).
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleting, setDeleting] = useState(false);

  const [search, setSearch] = useState("");
  const [view, setView] = useState<InboxView>(() =>
    viewFromFilter(initialFilter, initialPlatform),
  );
  const patchView = useCallback(
    (patch: Partial<InboxView>) => setView((prev) => ({ ...prev, ...patch })),
    [],
  );
  const [oldestFirst, setOldestFirst] = useState(false);
  const { user } = useAuth();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  // The parent may already hold the list from an earlier visit.
  const [loading, setLoading] = useState(conversations.length === 0);
  const [tags, setTags] = useState<Tag[]>([]);
  const [members, setMembers] = useState<FilterOption[]>([]);

  // The column starts open and is reconciled after mount, so the server
  // and first client render agree.
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelFits, setPanelFits] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    const restore = () => {
      try {
        setPanelOpen(localStorage.getItem(FILTER_PANEL_STORAGE_KEY) !== "false");
      } catch {
        // Storage can be unavailable (private browsing); keep the default.
      }
    };
    restore();
    const mq = window.matchMedia?.(FILTER_PANEL_MEDIA_QUERY);
    if (!mq) return;
    const apply = () => setPanelFits(mq.matches);
    apply();
    mq.addEventListener?.("change", apply);
    return () => mq.removeEventListener?.("change", apply);
  }, []);
  const showPanel = (next: boolean) => {
    setPanelOpen(next);
    try {
      localStorage.setItem(FILTER_PANEL_STORAGE_KEY, String(next));
    } catch {
      // Best effort.
    }
  };

  // Keep the latest callback in a ref so the fetch effect below can
  // have a stable, empty-dep identity. Previously the fetch useCallback
  // depended on `onConversationsLoaded`, which depends on the parent's
  // `deepLinkConvId` — so every URL change (including one the parent
  // triggered via router.replace after a click) caused a fresh
  // conversations fetch. That extra refetch was the trigger for the
  // deep-link auto-select running a second time and wiping the active
  // thread's messages.
  // Mutation lives in an effect (not render) per React 19's refs rule;
  // the fetch runs once on mount so it's fine to read the slightly
  // older value — the very next render updates the ref for any
  // subsequent async completion.
  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .order("last_message_at", { ascending: false });

      if (cancelled) return;

      if (error) {
        // Supabase errors have non-enumerable properties — log fields explicitly
        console.error("Failed to fetch conversations:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        setLoading(false);
        return;
      }

      onConversationsLoadedRef.current(normalizeConversations(data ?? []));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus — catches
    // up on any events sent while the WS was disconnected or throttled.
  }, [resyncToken]);

  // Tag definitions for the filter picker — loaded once so labels/colours
  // stay stable regardless of which conversations happen to be loaded.
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const [tagRows, memberRows] = await Promise.all([
        supabase.from("tags").select("*").order("name"),
        supabase.from("profiles").select("user_id, full_name").order("full_name"),
      ]);
      if (cancelled) return;
      if (tagRows.data) setTags(tagRows.data as Tag[]);
      if (memberRows.data) {
        setMembers(
          memberRows.data.map((m) => ({
            value: m.user_id as string,
            label: (m.full_name as string | null) || t("unknown"),
          })),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t]);

  // Company options are derived from the loaded conversations — there's no
  // separate companies table, and only companies with a live conversation
  // are worth offering as an inbox filter.
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const co = c.contact?.company?.trim();
      if (co) set.add(co);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const ctx: InboxContext = useMemo(
    () => ({
      userId: user?.id ?? null,
      now,
      defaultNumberId: numbers.find((n) => n.is_default)?.id ?? null,
    }),
    [user?.id, now, numbers],
  );

  const counts = useMemo(
    () => ({
      all: countByStatus(conversations, view, "all", ctx),
      mine: countByStatus(conversations, view, "mine", ctx),
      unassigned: countByStatus(conversations, view, "unassigned", ctx),
    }),
    [conversations, view, ctx],
  );

  const numberName = useCallback(
    (n: WaNumber) => n.label || `…${n.phone_number_id.slice(-4)}`,
    [],
  );
  const channelOptions: FilterOption[] = useMemo(
    () => [
      { value: "whatsapp", label: CHANNEL_NAMES.whatsapp },
      ...(numbers.length > 1
        ? numbers.map((n) => ({ value: `number:${n.id}`, label: numberName(n) }))
        : []),
      { value: "messenger", label: CHANNEL_NAMES.messenger },
      { value: "instagram", label: CHANNEL_NAMES.instagram },
    ],
    [numbers, numberName],
  );

  /** Which of our numbers the chat is on; only useful with several. */
  const numberLabel = (conv: Conversation): string | null => {
    if (numbers.length < 2 || channelOf(conv) !== "whatsapp") return null;
    const row =
      numbers.find((n) => n.id === conv.whatsapp_config_id) ??
      numbers.find((n) => n.is_default);
    return row ? numberName(row) : null;
  };

  const filtered = useMemo(() => {
    let result = applyInboxView(conversations, view, ctx);

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((c) => {
        const name = c.contact?.name?.toLowerCase() ?? "";
        const phone = c.contact?.phone?.toLowerCase() ?? "";
        const igUser = c.contact?.ig_username?.toLowerCase() ?? "";
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        return (
          name.includes(q) ||
          phone.includes(q) ||
          igUser.includes(q) ||
          lastMsg.includes(q)
        );
      });
    }

    if (oldestFirst) {
      result = [...result].sort((a, b) =>
        (a.last_message_at ?? "").localeCompare(b.last_message_at ?? ""),
      );
    }

    return result;
  }, [conversations, view, ctx, search, oldestFirst]);

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSelect = useCallback(
    (conv: Conversation) => {
      if (selectMode) {
        toggleSelected(conv.id);
        return;
      }
      onSelect(conv);
    },
    [onSelect, selectMode, toggleSelected]
  );

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  const handleDeleteSelected = useCallback(async () => {
    if (!onDeleteConversations || selectedIds.size === 0) return;
    if (!window.confirm(t("deleteChatsConfirm", { count: selectedIds.size }))) return;
    setDeleting(true);
    const ok = await onDeleteConversations(Array.from(selectedIds));
    setDeleting(false);
    if (ok) exitSelectMode();
  }, [onDeleteConversations, selectedIds, t, exitSelectMode]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((c) => selectedIds.has(c.id));
  const toggleSelectAll = () => {
    setSelectedIds(allVisibleSelected ? new Set() : new Set(filtered.map((c) => c.id)));
  };

  const title =
    view.status === "all"
      ? t(`scope.${view.scope}`)
      : `${t(`scope.${view.scope}`)} · ${t(`status.${view.status}`)}`;
  const details = activeDetailCount(view);
  const columnShown = panelFits && panelOpen;
  const panel = {
    view,
    onChange: patchView,
    counts,
    members,
    channels: channelOptions,
    companies,
    tags,
  };
  const iconButton =
    "relative flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

  return (
    <div className="flex h-full w-full min-w-0">
      {columnShown && (
        <div className="hidden w-60 shrink-0 border-r border-border min-[90rem]:block">
          <InboxFilterPanel {...panel} onCollapse={() => showPanel(false)} />
        </div>
      )}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="left" className="w-72 gap-0 p-0">
          <SheetTitle className="sr-only">{t("filters")}</SheetTitle>
          <InboxFilterPanel {...panel} onPicked={() => setSheetOpen(false)} />
        </SheetContent>
      </Sheet>

    {/* w-full on mobile so the list occupies the whole viewport when it's
        the single pane showing; fixed on desktop where it shares the row
        with the thread + contact sidebar. */}
    <div className="flex h-full w-full min-w-0 flex-col border-r border-border bg-card lg:w-80">
      <div className="flex h-14 shrink-0 items-center gap-0.5 border-b border-border pr-2 pl-4">
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
          {title}
        </h1>
        {!columnShown && (
          <button
            type="button"
            onClick={() => (panelFits ? showPanel(true) : setSheetOpen(true))}
            aria-label={t("showFilters")}
            title={t("filters")}
            className={iconButton}
          >
            <SlidersHorizontal className="size-4.5" />
            {details > 0 && (
              <span className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                {details}
              </span>
            )}
          </button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={t("sort")} title={t("sort")} className={iconButton}>
            <ArrowUpDown className="size-4.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {[false, true].map((oldest) => (
              <DropdownMenuItem key={String(oldest)} onClick={() => setOldestFirst(oldest)}>
                <span className="flex-1">{t(oldest ? "sortOldest" : "sortNewest")}</span>
                {oldestFirst === oldest && <Check className="size-4 text-primary" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {canDelete && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t("moreOptions")}
              title={t("moreOptions")}
              className={iconButton}
            >
              <MoreVertical className="size-4.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setSelectMode(true)}>
                <ListChecks className="size-4" />
                {t("selectChats")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="space-y-2 border-b border-border p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={handleSearchChange}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="h-10 pl-9 text-sm"
          />
        </div>

        {selectMode && (
          <div className="flex items-center gap-2 rounded-md bg-muted px-2 py-1.5">
            <Checkbox
              checked={allVisibleSelected}
              onCheckedChange={toggleSelectAll}
              aria-label={t("selectAllChats")}
            />
            <span className="flex-1 text-xs text-foreground">
              {t("chatsSelected", { count: selectedIds.size })}
            </span>
            <Button
              size="sm"
              variant="destructive"
              className="h-7 gap-1 px-2 text-xs"
              disabled={selectedIds.size === 0 || deleting}
              onClick={() => void handleDeleteSelected()}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t("deleteChats")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={exitSelectMode}
              disabled={deleting}
            >
              {t("cancelSelect")}
            </Button>
          </div>
        )}
      </div>

      {/* Conversation Items.
          `min-h-0` is load-bearing: a flex child defaults to
          min-height:auto, so without it this ScrollArea grows to fit
          every conversation instead of shrinking to the remaining
          space — the list then overflows and gets clipped by the
          parent's overflow-hidden with no scrollbar (issue #229). */}
      <ScrollArea className="min-h-0 flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">{t("noConversations")}</p>
          </div>
        ) : (
          <div className="flex flex-col">
            {filtered.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                isActive={!selectMode && conv.id === activeConversationId}
                onSelect={handleSelect}
                selectMode={selectMode}
                checked={selectedIds.has(conv.id)}
                numberLabel={numberLabel(conv)}
                t={t}
              />
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
    </div>
  );
}

/** "3:42 PM" today, "Mon" this week, "12 Dec" before that. */
function shortTime(iso: string, locale: string): string {
  const d = new Date(iso);
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  if (d.getTime() >= startOfToday) {
    return d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  }
  if (startOfToday - d.getTime() < 6 * 24 * 60 * 60 * 1000) {
    return d.toLocaleDateString(locale, { weekday: "short" });
  }
  return d.toLocaleDateString(locale, { day: "numeric", month: "short" });
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  selectMode?: boolean;
  checked?: boolean;
  numberLabel?: string | null;
  t: ReturnType<typeof useTranslations>;
}

function ConversationItem({
  conversation,
  isActive,
  onSelect,
  selectMode = false,
  checked = false,
  numberLabel,
  t,
}: ConversationItemProps) {
  const locale = useLocale();
  const contact = conversation.contact;
  const channel = channelOf(conversation);
  const displayName = contact?.name || contact?.phone || t("unknown");
  const initials = displayName.charAt(0).toUpperCase();

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const time = conversation.last_message_at
    ? shortTime(conversation.last_message_at, locale)
    : "";
  const unread = conversation.unread_count > 0;

  return (
    <button
      onClick={handleClick}
      aria-pressed={selectMode ? checked : undefined}
      className={cn(
        "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50",
        isActive && "bg-primary-soft hover:bg-primary-soft",
        selectMode && checked && "bg-primary/5"
      )}
    >
      {selectMode && (
        <span
          aria-hidden
          className={cn(
            "mt-3 flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
            checked
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-card"
          )}
        >
          {checked && (
            <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          )}
        </span>
      )}
      {/* Avatar, with a small badge for the channel the thread lives on */}
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-foreground">
        {contact?.avatar_url ? (
          <img
            src={contact.avatar_url}
            alt={displayName}
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          initials
        )}
        <span
          className="absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full border border-border bg-card"
          title={CHANNEL_NAMES[channel]}
        >
          <ChannelIcon channel={channel} className="size-2.5" />
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex h-5 items-center justify-between gap-2">
          <span
            dir="auto"
            className={cn(
              "truncate text-sm text-foreground",
              unread ? "font-semibold" : "font-medium",
            )}
          >
            {displayName}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {/* Open is the norm; only the exceptions are marked. */}
            {conversation.status !== "open" && (
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                {t(`status.${conversation.status}`)}
              </span>
            )}
            {unread && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                {conversation.unread_count}
              </span>
            )}
          </span>
        </div>
        {numberLabel && (
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <RadioTower className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{numberLabel}</span>
          </p>
        )}
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p
            dir="auto"
            className={cn(
              "min-w-0 flex-1 truncate text-[13px]",
              unread ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {conversation.last_message_text || t("noMessagesYet")}
          </p>
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{time}</span>
        </div>
      </div>
    </button>
  );
}
