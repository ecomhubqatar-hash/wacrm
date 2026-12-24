import type { SupabaseClient } from "@supabase/supabase-js";

import { loadChannelStats } from "@/lib/dashboard/channels";
import {
  browserTimeZone,
  DEFAULT_OVERVIEW_RANGE,
  loadOverview,
  OVERVIEW_RANGES,
} from "@/lib/dashboard/overview";
import { loadActivity } from "@/lib/dashboard/queries";
import {
  CONVERSATION_SELECT,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import { fetchAccountTags, fetchAccountTemplates } from "@/lib/settings/account-catalog";
import { preloadView, recallView } from "@/lib/view-cache";
import type { Contact, Conversation, Message, Pipeline, Tag } from "@/types";

/**
 * Loads every main screen's first view in the background after sign-in, so
 * the first click on a menu item shows data instead of a spinner.
 *
 * Each entry must have the exact shape its screen remembers under the same
 * key (`useRememberView` / `recallView`): change one, change the other. The
 * screens still refetch when opened.
 */

/** Chats whose messages are fetched ahead. */
const PRELOADED_CHATS = 10;
/** Same as REMEMBERED_MESSAGES in the inbox page. */
const PRELOADED_MESSAGES = 50;
const CONTACTS_PAGE_SIZE = 25;
/** Kept low so the screen the user is actually looking at loads first. */
const CONCURRENCY = 3;

interface PreloadContext {
  db: SupabaseClient;
  accountId: string;
  /** Lets a caller stop the queue, e.g. on sign-out. */
  cancelled: () => boolean;
}

type Job = () => Promise<void>;

function rowsOrThrow<T>(result: { data: unknown; error: unknown }): T[] {
  if (result.error) throw result.error;
  return (result.data ?? []) as T[];
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

async function runQueue(jobs: Job[], cancelled: () => boolean): Promise<void> {
  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let job = queue.shift(); job && !cancelled(); job = queue.shift()) {
        await job();
      }
    }),
  );
}

export async function preloadViews({
  db,
  accountId,
  cancelled,
}: PreloadContext): Promise<void> {
  const inbox: Job = () =>
    preloadView("inbox:conversations", async () =>
      normalizeConversations(
        rowsOrThrow(
          await db
            .from("conversations")
            .select(CONVERSATION_SELECT)
            .order("last_message_at", { ascending: false }),
        ),
      ),
    );

  const contacts: Job = () =>
    preloadView("contacts", async () => {
      const page = await db
        .from("contacts")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(0, CONTACTS_PAGE_SIZE - 1);
      const rows = rowsOrThrow<Contact>(page);
      const links = rows.length
        ? rowsOrThrow<{ contact_id: string; tag_id: string }>(
            await db
              .from("contact_tags")
              .select("contact_id, tag_id")
              .in("contact_id", rows.map((c) => c.id)),
          )
        : [];
      return {
        contacts: rows.map((c) => ({
          ...c,
          tagIds: links.filter((l) => l.contact_id === c.id).map((l) => l.tag_id),
        })),
        totalCount: page.count ?? rows.length,
      };
    });

  const tags: Job = () =>
    preloadView("contacts:tags", async () =>
      Object.fromEntries(
        rowsOrThrow<Tag>(await db.from("tags").select("*")).map((t) => [t.id, t]),
      ),
    );

  const pipelines: Job = async () => {
    await preloadView("pipelines", async () =>
      rowsOrThrow<Pipeline>(
        await db.from("pipelines").select("*").order("created_at"),
      ),
    );
    const first = recallView<Pipeline[]>("pipelines")?.[0];
    if (!first) return;
    await preloadView(`pipelines:board:${first.id}`, async () => {
      const [stages, deals] = await Promise.all([
        db
          .from("pipeline_stages")
          .select("*")
          .eq("pipeline_id", first.id)
          .order("position"),
        db
          .from("deals")
          .select("*, contact:contacts(*), assignee:profiles!deals_assigned_to_fkey(*)")
          .eq("pipeline_id", first.id)
          .order("created_at", { ascending: false }),
      ]);
      return {
        pipelineId: first.id,
        stages: rowsOrThrow(stages),
        deals: rowsOrThrow(deals),
      };
    });
    await preloadView("pipelines:selected", async () => first.id);
  };

  const newestFirst = (key: string, table: string): Job => () =>
    preloadView(key, async () =>
      rowsOrThrow(
        await db.from(table).select("*").order("created_at", { ascending: false }),
      ),
    );

  const fromApi = (key: string, url: string, field: string): Job => () =>
    preloadView(key, async () => (await getJson<Record<string, unknown>>(url))[field]);

  const inboxLoaded = inbox();
  // Each waits for the chat list only, so a slow screen can't hold them up.
  const chats = Array.from(
    { length: PRELOADED_CHATS },
    (_, i): Job =>
      async () => {
        await inboxLoaded;
        const chat = recallView<Conversation[]>("inbox:conversations")?.[i];
        if (!chat) return;
        await preloadView(`inbox:messages:${chat.id}`, async () =>
          rowsOrThrow<Message>(
            await db
              .from("messages")
              .select("*")
              .eq("conversation_id", chat.id)
              .order("created_at", { ascending: false })
              .order("id", { ascending: false })
              .limit(PRELOADED_MESSAGES),
          ).reverse(),
        );
      },
  );

  await runQueue(
    [
      // What the menu opens, roughly most used first.
      contacts,
      tags,
      newestFirst("broadcasts", "broadcasts"),
      fromApi("flows", "/api/flows", "flows"),
      newestFirst("automations", "automations"),
      pipelines,
      () => preloadView("templates", () => fetchAccountTemplates(db, accountId)),
      () =>
        preloadView("agents:configured", async () =>
          Boolean((await getJson<{ configured?: boolean }>("/api/ai/config")).configured),
        ),
      ...chats,
      // Everything one step further in.
      () =>
        preloadView("dashboard:channels", async () =>
          (await loadChannelStats(db, DEFAULT_OVERVIEW_RANGE)) ?? undefined,
        ),
      () => preloadView("dashboard:activity", () => loadActivity(db, 50)),
      ...[
        DEFAULT_OVERVIEW_RANGE,
        ...OVERVIEW_RANGES.filter((r) => r !== DEFAULT_OVERVIEW_RANGE),
      ].map(
        (days): Job =>
          () =>
            preloadView(`dashboard:overview:${days}`, () =>
              loadOverview(db, days, browserTimeZone()),
            ),
      ),
      () =>
        preloadView("settings:channels", async () => {
          const [list, team] = await Promise.all([
            getJson<{ channels: unknown[]; canManage?: boolean }>("/api/channels"),
            getJson<{ members?: unknown[] }>("/api/account/members"),
          ]);
          return {
            channels: list.channels,
            canManage: !!list.canManage,
            members: team.members ?? [],
          };
        }),
      fromApi("settings:members", "/api/account/members", "members"),
      fromApi("settings:quick-replies", "/api/quick-replies", "quick_replies"),
      () => preloadView("settings:social", () => getJson("/api/social/channels")),
      () => preloadView("settings:tags", () => fetchAccountTags(db, accountId)),
      () =>
        preloadView("settings:custom-fields", async () =>
          rowsOrThrow(await db.from("custom_fields").select("*").order("field_name")),
        ),
    ],
    cancelled,
  );
}
