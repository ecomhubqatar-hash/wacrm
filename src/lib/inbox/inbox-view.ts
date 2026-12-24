import type { Conversation } from "@/types";
import { matchesContactFilters } from "./conversations";
import { applyInboxFilter, type InboxFilter } from "./inbox-filters";

/** Whose chats the list shows. */
export type InboxScope = "all" | "mine" | "unassigned";

/** The status picked inside a scope. "unassigned" is a scope of its own. */
export type InboxStatus = Exclude<InboxFilter, "unassigned">;

export const INBOX_SCOPES: InboxScope[] = ["all", "mine", "unassigned"];
export const INBOX_STATUSES: InboxStatus[] = [
  "all",
  "open",
  "unread",
  "waiting",
  "expiring",
  "pending",
  "closed",
];

export type InboxDateRange = "all" | "today" | "7d" | "30d";
export const INBOX_DATE_RANGES: InboxDateRange[] = ["all", "today", "7d", "30d"];

export interface InboxView {
  scope: InboxScope;
  status: InboxStatus;
  memberId: string | null;
  tagIds: string[];
  company: string | null;
  /** "all", a platform, or `number:<whatsapp_config id>`. */
  channel: string;
  dateRange: InboxDateRange;
}

export const DEFAULT_INBOX_VIEW: InboxView = {
  scope: "all",
  status: "all",
  memberId: null,
  tagIds: [],
  company: null,
  channel: "all",
  dateRange: "all",
};

/** Turns a `?filter=` deep link (dashboard cards) into a view. */
export function viewFromFilter(filter: InboxFilter, channel = "all"): InboxView {
  return filter === "unassigned"
    ? { ...DEFAULT_INBOX_VIEW, channel, scope: "unassigned", status: "open" }
    : { ...DEFAULT_INBOX_VIEW, channel, status: filter };
}

function inScope(c: Conversation, scope: InboxScope, userId: string | null) {
  if (scope === "mine") return !!userId && c.assigned_agent_id === userId;
  if (scope === "unassigned") return !c.assigned_agent_id;
  return true;
}

function rangeStart(range: InboxDateRange, now: number): number | null {
  if (range === "all") return null;
  if (range === "today") return new Date(now).setHours(0, 0, 0, 0);
  return now - (range === "7d" ? 7 : 30) * 24 * 60 * 60 * 1000;
}

export interface InboxContext {
  userId: string | null;
  now: number;
  /** Chats with no number recorded belong to the default one. */
  defaultNumberId: string | null;
}

/** Everything except scope and status, which the counts are split by. */
function applyDetails(
  conversations: Conversation[],
  view: InboxView,
  { now, defaultNumberId }: InboxContext,
): Conversation[] {
  const from = rangeStart(view.dateRange, now);
  return conversations.filter((c) => {
    if (view.memberId && c.assigned_agent_id !== view.memberId) return false;
    if (!matchesContactFilters(c, view)) return false;
    if (view.channel !== "all") {
      const platform = c.channel ?? "whatsapp";
      if (view.channel.startsWith("number:")) {
        if (platform !== "whatsapp") return false;
        const number = c.whatsapp_config_id ?? defaultNumberId;
        if (`number:${number}` !== view.channel) return false;
      } else if (platform !== view.channel) return false;
    }
    if (from !== null) {
      if (!c.last_message_at) return false;
      if (new Date(c.last_message_at).getTime() < from) return false;
    }
    return true;
  });
}

export function applyInboxView(
  conversations: Conversation[],
  view: InboxView,
  ctx: InboxContext,
): Conversation[] {
  const scoped = applyDetails(conversations, view, ctx).filter((c) =>
    inScope(c, view.scope, ctx.userId),
  );
  return applyInboxFilter(scoped, view.status, ctx.now);
}

/** Chats per status inside one scope, honouring the detail filters. */
export function countByStatus(
  conversations: Conversation[],
  view: InboxView,
  scope: InboxScope,
  ctx: InboxContext,
): Record<InboxStatus, number> {
  const scoped = applyDetails(conversations, view, ctx).filter((c) =>
    inScope(c, scope, ctx.userId),
  );
  return Object.fromEntries(
    INBOX_STATUSES.map((s) => [s, applyInboxFilter(scoped, s, ctx.now).length]),
  ) as Record<InboxStatus, number>;
}

/** How many of the detail filters are on, for the Filters button badge. */
export function activeDetailCount(view: InboxView): number {
  return [
    view.memberId !== null,
    view.tagIds.length > 0,
    view.company !== null,
    view.channel !== "all",
    view.dateRange !== "all",
  ].filter(Boolean).length;
}
