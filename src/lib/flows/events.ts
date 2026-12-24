/**
 * Starts bots for things that happen in the CRM without a customer
 * message: a chat was closed, a customer was added, a template arrived.
 *
 * The database queues those in `flow_events` (migration 068), whoever
 * made the change. `startDueBots()` empties the queue. It is called
 * after every WhatsApp webhook, by the browser right after a change that
 * may start a bot, and by the flows cron as the safety net.
 *
 * Two rules keep bots from talking over each other or in circles:
 *   - One bot per customer at a time (the engine's own rule).
 *   - An event is dropped when a bot was running for that customer at
 *     any point since it happened. So what a bot does itself (closing
 *     the chat, assigning it) never starts another bot, and a message
 *     that already got a bot's answer doesn't get a second one.
 */

import { supabaseAdmin } from "./admin-client";
import { flowListensOnChannel, resumeDueDelays, startFlowForContact } from "./engine";
import { isWorkspaceOpen } from "@/lib/platform/plan";
import { findOrCreateConversationRow } from "@/lib/whatsapp/resolve-conversation";
import type {
  DispatchInboundResult,
  EventTriggerConfig,
  FlowEventType,
  FlowRow,
  TriggerChannelFilter,
} from "./types";

type AdminClient = ReturnType<typeof supabaseAdmin>;

export interface FlowEventRow {
  id: string;
  account_id: string;
  contact_id: string;
  conversation_id: string | null;
  event_type: FlowEventType;
  payload: Record<string, unknown>;
  created_at: string;
}

const BATCH = 25;
/** An event nobody picked up in this long is no longer worth acting on. */
export const MAX_EVENT_AGE_MS = 60 * 60 * 1000;
const KEEP_PROCESSED_MS = 7 * 24 * 60 * 60 * 1000;

/** Does this bot want this event? Pure, for tests. */
export function flowWantsEvent(
  flow: Pick<FlowRow, "trigger_type" | "trigger_config">,
  event: Pick<FlowEventRow, "event_type" | "payload">,
): boolean {
  if (flow.trigger_type !== event.event_type) return false;
  const cfg = (flow.trigger_config ?? {}) as EventTriggerConfig;
  if (event.event_type === "contact_field_changed" && cfg.field) {
    return cfg.field === event.payload.field;
  }
  if (event.event_type === "template_delivered" && cfg.template_name) {
    return cfg.template_name === event.payload.template_name;
  }
  return true;
}

/** Saved values the bot starts with. */
function varsFromEvent(event: FlowEventRow): Record<string, unknown> {
  switch (event.event_type) {
    case "contact_field_changed":
      return { new_value: event.payload.value ?? "" };
    case "template_delivered":
      return { template_name: event.payload.template_name ?? "" };
    default:
      return {};
  }
}

async function botRanSince(db: AdminClient, event: FlowEventRow): Promise<boolean> {
  const { data, error } = await db
    .from("flow_runs")
    .select("id")
    .eq("account_id", event.account_id)
    .eq("contact_id", event.contact_id)
    .or(`status.eq.active,ended_at.gte."${event.created_at}"`)
    .limit(1);
  // Can't tell → stay quiet rather than message a customer twice.
  return !!error || (data ?? []).length > 0;
}

/**
 * Start `flow` for a contact, opening a chat first when there is none.
 * A new chat uses the bot's own number when it is limited to some.
 */
export async function startFlowForKnownContact(
  db: AdminClient,
  flow: FlowRow,
  input: {
    contactId: string;
    conversationId: string | null;
    vars: Record<string, unknown>;
    source: Record<string, unknown>;
  },
): Promise<DispatchInboundResult> {
  const channelIds = (flow.trigger_config as TriggerChannelFilter | null)?.channel_ids ?? [];
  let conversationId = input.conversationId;
  if (!conversationId) {
    const conversation = await findOrCreateConversationRow(
      db,
      flow.account_id,
      input.contactId,
      flow.user_id,
    );
    conversationId = conversation.id;
    if (conversation.created && channelIds.length > 0) {
      await db
        .from("conversations")
        .update({ whatsapp_config_id: channelIds[0] })
        .eq("id", conversationId)
        .eq("account_id", flow.account_id);
    }
  }
  const { data: conversation } = await db
    .from("conversations")
    .select("channel, whatsapp_config_id")
    .eq("id", conversationId)
    .eq("account_id", flow.account_id)
    .maybeSingle();
  const chat = conversation as { channel?: string | null; whatsapp_config_id?: string | null } | null;
  if (!chat || (chat.channel ?? "whatsapp") !== "whatsapp") {
    return { consumed: false, outcome: "no_match" };
  }
  // A chat not tied to a number yet goes out from the default one; only
  // a chat that is clearly on another number is out of this bot's reach.
  if (chat.whatsapp_config_id && !flowListensOnChannel(flow, chat.whatsapp_config_id)) {
    return { consumed: false, outcome: "no_match" };
  }
  return startFlowForContact(flow, { ...input, conversationId });
}

async function handleEvent(db: AdminClient, event: FlowEventRow, now: Date): Promise<boolean> {
  // Claim it first, so two callers never start the same bot twice.
  const { data: claimed } = await db
    .from("flow_events")
    .update({ processed_at: now.toISOString() })
    .eq("id", event.id)
    .is("processed_at", null)
    .select("id");
  if (!Array.isArray(claimed) || claimed.length !== 1) return false;
  if (now.getTime() - Date.parse(event.created_at) > MAX_EVENT_AGE_MS) return false;

  const { data: flows } = await db
    .from("flows")
    .select("*")
    .eq("account_id", event.account_id)
    .eq("status", "active")
    .eq("trigger_type", event.event_type)
    .order("created_at", { ascending: true });
  const wanting = ((flows ?? []) as FlowRow[]).filter((f) => flowWantsEvent(f, event));
  if (wanting.length === 0 || (await botRanSince(db, event))) return false;
  if (!(await isWorkspaceOpen(db, event.account_id))) return false;

  for (const flow of wanting) {
    const result = await startFlowForKnownContact(db, flow, {
      contactId: event.contact_id,
      conversationId: event.conversation_id,
      vars: varsFromEvent(event),
      source: { event_id: event.id },
    });
    if (result.consumed) return true;
  }
  return false;
}

/** Start the bots the queue asks for. Returns how many were started. */
export async function drainFlowEvents(now: Date = new Date()): Promise<number> {
  const db = supabaseAdmin();
  const { data, error } = await db
    .from("flow_events")
    .select("*")
    .is("processed_at", null)
    .order("created_at", { ascending: true })
    .limit(BATCH);
  if (error) {
    console.error("[flows] reading flow_events failed:", error.message);
    return 0;
  }
  let started = 0;
  for (const event of (data ?? []) as FlowEventRow[]) {
    try {
      if (await handleEvent(db, event, now)) started += 1;
    } catch (err) {
      console.error(
        "[flows] event failed:",
        event.id,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return started;
}

/** Everything a bot may be waiting for. Never throws. */
export async function startDueBots(
  now: Date = new Date(),
): Promise<{ started: number; resumed: number }> {
  try {
    const started = await drainFlowEvents(now);
    const resumed = await resumeDueDelays(now);
    return { started, resumed };
  } catch (err) {
    console.error("[flows] startDueBots failed:", err instanceof Error ? err.message : err);
    return { started: 0, resumed: 0 };
  }
}

/** Drop old handled events. Called from the cron only. */
export async function cleanFlowEvents(now: Date = new Date()): Promise<void> {
  const { error } = await supabaseAdmin()
    .from("flow_events")
    .delete()
    .lt("processed_at", new Date(now.getTime() - KEEP_PROCESSED_MS).toISOString());
  if (error) console.error("[flows] cleaning flow_events failed:", error.message);
}
