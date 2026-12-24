/**
 * Executors for the bot-studio blocks (migrations 063 and 068).
 *
 * Each executor runs one auto-advancing block and reports where the run
 * should go next. The advance loop in engine.ts owns logging, failure
 * handling and the `delay` block (which suspends), so everything here is
 * "do the side effect, pick the branch".
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { engineSendLocation, engineSendText } from "./meta-send";
import { formatDateValue } from "./format";
import { DIAL_CODES, toInternationalPhone } from "@/lib/broadcast-lists/import-sheet";
import { engineSendTemplate } from "@/lib/automations/meta-send";
import { isDeliverableUrl, publicOnly } from "@/lib/webhooks/ssrf";
import { isWithinWorkingHours, parseWorkingHours } from "@/lib/inbox/working-hours";
import { loadAiConfig } from "@/lib/ai/config";
import { claimAiCredits, generateClaimedReply } from "@/lib/ai/credits";
import { buildConversationContext } from "@/lib/ai/context";
import { retrieveKnowledge } from "@/lib/ai/knowledge";
import { latestUserMessage } from "@/lib/ai/query";
import { MANAGED_MAX_PROMPT_CHARS, buildSystemPrompt } from "@/lib/ai/defaults";
import { logAiUsage } from "@/lib/ai/usage";
import type {
  AddToListNodeConfig,
  AiReplyNodeConfig,
  AssignAgentNodeConfig,
  BusinessHoursNodeConfig,
  DelayNodeConfig,
  FlowNodeRow,
  FlowRunRow,
  FormatDateNodeConfig,
  FormatPhoneNodeConfig,
  HttpRequestNodeConfig,
  OptOutNodeConfig,
  SendLocationNodeConfig,
  SendTemplateNodeConfig,
  SetFieldNodeConfig,
  SwitchNodeConfig,
} from "./types";

export type StudioStepResult =
  | { kind: "next"; next: string | null; detail?: Record<string, unknown> }
  | { kind: "fail"; reason: string; detail?: string };

// ------------------------------------------------------------
// Pure helpers (unit tested)
// ------------------------------------------------------------

const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 } as const;
export const MAX_DELAY_MS = 30 * UNIT_MS.days;

/** Milliseconds a delay block waits, clamped to 1 minute … 30 days. */
export function delayMs(cfg: Pick<DelayNodeConfig, "amount" | "unit">): number {
  const amount = Number(cfg.amount);
  const unit = UNIT_MS[cfg.unit as keyof typeof UNIT_MS] ?? UNIT_MS.minutes;
  if (!Number.isFinite(amount) || amount <= 0) return UNIT_MS.minutes;
  return Math.min(Math.max(amount * unit, UNIT_MS.minutes), MAX_DELAY_MS);
}

/** First case whose value matches (case-insensitive). */
export function pickSwitchCase(
  cfg: Pick<SwitchNodeConfig, "operator" | "cases">,
  subject: string | undefined,
): { id: string; next_node_key: string } | null {
  if (subject === undefined) return null;
  const s = subject.trim().toLowerCase();
  for (const c of cfg.cases ?? []) {
    const v = String(c.value ?? "").trim().toLowerCase();
    if (!v) continue;
    const hit = cfg.operator === "contains" ? s.includes(v) : s === v;
    if (hit) return { id: c.id, next_node_key: c.next_node_key };
  }
  return null;
}

/** Read "a.b.0.c" out of parsed JSON. */
export function readJsonPath(data: unknown, path: string): unknown {
  let cur: unknown = data;
  for (const part of path.split(".").map((p) => p.trim()).filter(Boolean)) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const i = Number(part);
      cur = Number.isInteger(i) ? cur[i] : undefined;
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export interface TemplateScope {
  vars: Record<string, unknown>;
  contact?: Record<string, unknown> | null;
}

/**
 * Fill `{{vars.x}}` and `{{contact.name|phone|email|company}}`.
 * `escapeJson` escapes each value for use inside a JSON string.
 */
export function fillTemplate(
  template: string,
  scope: TemplateScope,
  escapeJson = false,
): string {
  if (!template) return "";
  return template.replace(
    /\{\{\s*(vars|contact)\.([a-zA-Z0-9_]+)\s*\}\}/g,
    (_, ns: string, key: string) => {
      const src = ns === "vars" ? scope.vars : scope.contact ?? {};
      const v = src?.[key];
      const s = v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);
      return escapeJson ? JSON.stringify(s).slice(1, -1) : s;
    },
  );
}

/** "974 5550 0101" → "+97455500101"; unreadable input comes back as it was. */
export function formatPhoneValue(
  value: string,
  dialCode: string,
  style: FormatPhoneNodeConfig["style"],
): string {
  const country = DIAL_CODES.find((c) => c.code === dialCode) ?? DIAL_CODES[0];
  const phone = toInternationalPhone(value, country);
  if (!phone) return value;
  return style === "digits" ? phone.slice(1) : phone;
}

const needsContact = (...texts: Array<string | undefined>) =>
  texts.some((t) => typeof t === "string" && t.includes("{{contact."));

// ------------------------------------------------------------
// DB helpers
// ------------------------------------------------------------

async function loadContact(
  db: SupabaseClient,
  contactId: string | null,
): Promise<Record<string, unknown> | null> {
  if (!contactId) return null;
  const { data } = await db
    .from("contacts")
    .select("name, phone, email, company")
    .eq("id", contactId)
    .maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

async function saveVars(db: SupabaseClient, run: FlowRunRow, vars: Record<string, unknown>) {
  run.vars = vars;
  await db.from("flow_runs").update({ vars }).eq("id", run.id);
}

/** Latest customer message text in the run's conversation. */
async function lastCustomerText(db: SupabaseClient, run: FlowRunRow): Promise<string | undefined> {
  if (!run.conversation_id) return undefined;
  const { data } = await db
    .from("messages")
    .select("content_text")
    .eq("conversation_id", run.conversation_id)
    .eq("sender_type", "customer")
    .order("created_at", { ascending: false })
    .limit(1);
  const text = (data as Array<{ content_text: string | null }> | null)?.[0]?.content_text;
  return typeof text === "string" ? text : undefined;
}

async function resolveSwitchSubject(
  db: SupabaseClient,
  run: FlowRunRow,
  cfg: SwitchNodeConfig,
): Promise<string | undefined> {
  switch (cfg.subject) {
    case "last_reply":
      return lastCustomerText(db, run);
    case "var": {
      const v = run.vars[cfg.subject_key];
      return v === undefined || v === null ? undefined : String(v);
    }
    case "tag": {
      // Matching tag cases by name: the subject is every tag name on the contact.
      const { data } = await db
        .from("contact_tags")
        .select("tags(name)")
        .eq("contact_id", run.contact_id!);
      const names = ((data ?? []) as Array<{ tags: { name?: string } | null }>)
        .map((r) => r.tags?.name)
        .filter(Boolean);
      return names.join(", ");
    }
    case "contact_field": {
      if (!["name", "email", "phone", "company"].includes(cfg.subject_key)) return undefined;
      const contact = await loadContact(db, run.contact_id);
      const v = contact?.[cfg.subject_key];
      return typeof v === "string" ? v : undefined;
    }
    default:
      return undefined;
  }
}

// ------------------------------------------------------------
// Executors
// ------------------------------------------------------------

async function sendTemplate(db: SupabaseClient, run: FlowRunRow, cfg: SendTemplateNodeConfig): Promise<StudioStepResult> {
  const contact = needsContact(...(cfg.params ?? [])) ? await loadContact(db, run.contact_id) : null;
  const params = (cfg.params ?? []).map((p) => fillTemplate(p, { vars: run.vars, contact }));
  const { whatsapp_message_id } = await engineSendTemplate({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    templateName: cfg.template_name,
    language: cfg.language,
    params,
  });
  return { kind: "next", next: cfg.next_node_key, detail: { whatsapp_message_id } };
}

function businessHours(cfg: BusinessHoursNodeConfig, now: Date): StudioStepResult {
  const hours = parseWorkingHours({ timezone: cfg.timezone, days: cfg.days });
  const open = hours ? isWithinWorkingHours(hours, now) : false;
  return { kind: "next", next: open ? cfg.open_next : cfg.closed_next, detail: { open } };
}

async function switchNode(db: SupabaseClient, run: FlowRunRow, cfg: SwitchNodeConfig): Promise<StudioStepResult> {
  const subject = await resolveSwitchSubject(db, run, cfg);
  const hit = pickSwitchCase(cfg, subject);
  return {
    kind: "next",
    next: hit ? hit.next_node_key : cfg.default_next,
    detail: { matched_case: hit?.id ?? null },
  };
}

async function assignAgent(db: SupabaseClient, run: FlowRunRow, cfg: AssignAgentNodeConfig): Promise<StudioStepResult> {
  if (!run.conversation_id) return { kind: "next", next: cfg.next_node_key };
  let agentId: string | null = null;
  if (cfg.mode === "specific") {
    agentId = cfg.agent_id ?? null;
  } else if (cfg.mode === "round_robin") {
    const { data: members } = await db
      .from("profiles")
      .select("user_id")
      .eq("account_id", run.account_id)
      .in("account_role", ["owner", "admin", "agent"]);
    const ids = ((members ?? []) as Array<{ user_id: string }>).map((m) => m.user_id);
    if (ids.length === 0) return { kind: "next", next: cfg.next_node_key, detail: { assigned_to: null } };
    // Fewest open chats wins; ties go to the first member listed.
    const { data: open } = await db
      .from("conversations")
      .select("assigned_agent_id")
      .eq("account_id", run.account_id)
      .neq("status", "closed")
      .in("assigned_agent_id", ids)
      .limit(5000);
    const load = new Map(ids.map((id) => [id, 0]));
    for (const row of (open ?? []) as Array<{ assigned_agent_id: string }>) {
      load.set(row.assigned_agent_id, (load.get(row.assigned_agent_id) ?? 0) + 1);
    }
    agentId = [...load.entries()].sort((a, b) => a[1] - b[1])[0][0];
  }
  const { error } = await db
    .from("conversations")
    .update({ assigned_agent_id: agentId, updated_at: new Date().toISOString() })
    .eq("id", run.conversation_id)
    .eq("account_id", run.account_id);
  if (error) return { kind: "fail", reason: "assign_failed", detail: error.message };
  return { kind: "next", next: cfg.next_node_key, detail: { assigned_to: agentId } };
}

async function closeConversation(db: SupabaseClient, run: FlowRunRow, next: string): Promise<StudioStepResult> {
  if (run.conversation_id) {
    await db
      .from("conversations")
      .update({ status: "closed", updated_at: new Date().toISOString() })
      .eq("id", run.conversation_id)
      .eq("account_id", run.account_id);
  }
  return { kind: "next", next };
}

async function setField(db: SupabaseClient, run: FlowRunRow, cfg: SetFieldNodeConfig): Promise<StudioStepResult> {
  const contact = needsContact(cfg.value) ? await loadContact(db, run.contact_id) : null;
  const value = fillTemplate(cfg.value ?? "", { vars: run.vars, contact });
  if (cfg.field.startsWith("custom:")) {
    const fieldId = cfg.field.slice("custom:".length);
    const { data: field } = await db
      .from("custom_fields")
      .select("id")
      .eq("id", fieldId)
      .eq("account_id", run.account_id)
      .maybeSingle();
    if (!field) return { kind: "fail", reason: "set_field_unknown_field" };
    const { error } = await db
      .from("contact_custom_values")
      .upsert(
        { contact_id: run.contact_id, custom_field_id: fieldId, value },
        { onConflict: "contact_id,custom_field_id" },
      );
    if (error) return { kind: "fail", reason: "set_field_failed", detail: error.message };
  } else {
    if (!["name", "email", "company"].includes(cfg.field)) {
      return { kind: "fail", reason: "set_field_unknown_field" };
    }
    const { error } = await db
      .from("contacts")
      .update({ [cfg.field]: value || null, updated_at: new Date().toISOString() })
      .eq("id", run.contact_id!)
      .eq("account_id", run.account_id);
    if (error) return { kind: "fail", reason: "set_field_failed", detail: error.message };
  }
  return { kind: "next", next: cfg.next_node_key };
}

const MAX_RESPONSE_CHARS = 100_000;

async function httpRequest(db: SupabaseClient, run: FlowRunRow, cfg: HttpRequestNodeConfig): Promise<StudioStepResult> {
  const onFail = (why: string): StudioStepResult => ({
    kind: "next",
    next: cfg.failure_next || cfg.next_node_key,
    detail: { ok: false, error: why },
  });
  const headerValues = (cfg.headers ?? []).map((h) => h.value);
  const contact = needsContact(cfg.url, cfg.body, ...headerValues)
    ? await loadContact(db, run.contact_id)
    : null;
  const scope = { vars: run.vars, contact };
  const url = fillTemplate(cfg.url, scope).trim();
  if (!/^https:\/\//i.test(url) || !(await isDeliverableUrl(url))) return onFail("destination_not_allowed");

  const method = (cfg.method ?? "POST").toUpperCase();
  const headers: Record<string, string> = {};
  for (const h of cfg.headers ?? []) {
    const k = (h.key ?? "").trim();
    if (k) headers[k] = fillTemplate(h.value ?? "", scope);
  }
  const hasBody = method !== "GET" && method !== "DELETE" && !!cfg.body?.trim();
  if (hasBody && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
    headers["content-type"] = "application/json";
  }

  let res: Response;
  try {
    res = await fetch(url, {
      dispatcher: publicOnly,
      method,
      headers,
      body: hasBody ? fillTemplate(cfg.body!, scope, true) : undefined,
      // A public URL could bounce to an internal one; never follow.
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    return onFail(err instanceof Error ? err.message : String(err));
  }
  if (!res.ok) return onFail(`status_${res.status}`);

  if (cfg.save?.length) {
    const text = (await res.text()).slice(0, MAX_RESPONSE_CHARS);
    let parsed: unknown = undefined;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    const vars = { ...run.vars };
    for (const s of cfg.save) {
      if (!s.var_key?.trim()) continue;
      const v = s.path?.trim() ? readJsonPath(parsed, s.path) : text;
      vars[s.var_key.trim()] = v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
    }
    await saveVars(db, run, vars);
  }
  return { kind: "next", next: cfg.next_node_key, detail: { ok: true, status: res.status } };
}

async function aiReply(db: SupabaseClient, run: FlowRunRow, cfg: AiReplyNodeConfig): Promise<StudioStepResult> {
  const cantAnswer = (why: string): StudioStepResult => ({
    kind: "next",
    next: cfg.handoff_next || cfg.next_node_key,
    detail: { replied: false, reason: why },
  });
  if (!run.conversation_id) return cantAnswer("no_conversation");
  const config = await loadAiConfig(db, run.account_id);
  if (!config) return cantAnswer("ai_not_set_up");

  const messages = await buildConversationContext(db, run.conversation_id);
  if (messages.length === 0) return cantAnswer("nothing_to_answer");
  if (!(await claimAiCredits(run.account_id, config.managed, "agent"))) return cantAnswer("no_ai_credits");
  const knowledge = await retrieveKnowledge(db, run.account_id, config, latestUserMessage(messages));
  const instructions = [config.systemPrompt, cfg.instructions?.trim()]
    .filter((p): p is string => !!p && !!p.trim())
    .join("\n\n");
  const userPrompt = config.managed ? instructions.slice(0, MANAGED_MAX_PROMPT_CHARS) : instructions;
  const systemPrompt = buildSystemPrompt({ userPrompt: userPrompt || null, mode: "auto_reply", knowledge });
  const { text, handoff, usage } = await generateClaimedReply(run.account_id, { config, systemPrompt, messages });
  void logAiUsage(db, {
    accountId: run.account_id,
    conversationId: run.conversation_id,
    mode: "auto_reply",
    provider: config.provider,
    model: config.model,
    usage,
  });
  if (handoff || !text?.trim()) return cantAnswer("ai_handoff");

  await engineSendText({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id,
    contactId: run.contact_id!,
    text,
    aiGenerated: true,
  });
  if (cfg.save_as?.trim()) await saveVars(db, run, { ...run.vars, [cfg.save_as.trim()]: text });
  return { kind: "next", next: cfg.next_node_key, detail: { replied: true } };
}

async function sendLocation(db: SupabaseClient, run: FlowRunRow, cfg: SendLocationNodeConfig): Promise<StudioStepResult> {
  const latitude = Number(cfg.latitude);
  const longitude = Number(cfg.longitude);
  const contact = needsContact(cfg.name, cfg.address) ? await loadContact(db, run.contact_id) : null;
  const scope = { vars: run.vars, contact };
  const { whatsapp_message_id } = await engineSendLocation({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    latitude,
    longitude,
    name: fillTemplate(cfg.name ?? "", scope).trim() || undefined,
    address: fillTemplate(cfg.address ?? "", scope).trim() || undefined,
  });
  return { kind: "next", next: cfg.next_node_key, detail: { whatsapp_message_id } };
}

async function addToList(db: SupabaseClient, run: FlowRunRow, cfg: AddToListNodeConfig): Promise<StudioStepResult> {
  // The bot runs with full database access, so check the list is ours.
  const { data: list } = await db
    .from("broadcast_lists")
    .select("id")
    .eq("id", cfg.list_id)
    .eq("account_id", run.account_id)
    .maybeSingle();
  // The list was deleted after the bot was built. Not worth stranding
  // the customer for: carry on and leave a trace in the run log.
  if (!list) return { kind: "next", next: cfg.next_node_key, detail: { list_missing: cfg.list_id } };

  const { error } =
    cfg.mode === "remove"
      ? await db
          .from("broadcast_list_members")
          .delete()
          .eq("list_id", cfg.list_id)
          .eq("contact_id", run.contact_id!)
      : await db
          .from("broadcast_list_members")
          .upsert(
            { list_id: cfg.list_id, contact_id: run.contact_id },
            { onConflict: "list_id,contact_id", ignoreDuplicates: true },
          );
  return {
    kind: "next",
    next: cfg.next_node_key,
    detail: error ? { list_error: error.message } : { list_id: cfg.list_id, mode: cfg.mode },
  };
}

async function optOut(db: SupabaseClient, run: FlowRunRow, cfg: OptOutNodeConfig): Promise<StudioStepResult> {
  const { error } = await db
    .from("contacts")
    .update({ opted_out_at: cfg.mode === "resume" ? null : new Date().toISOString() })
    .eq("id", run.contact_id!)
    .eq("account_id", run.account_id);
  // Failing loudly matters here: telling a customer "you're off the
  // list" when they aren't is worse than a stopped bot.
  if (error) return { kind: "fail", reason: "opt_out_failed", detail: error.message };
  return { kind: "next", next: cfg.next_node_key, detail: { broadcasts: cfg.mode } };
}

async function formatValue(
  db: SupabaseClient,
  run: FlowRunRow,
  cfg: { value: string; save_as: string; next_node_key: string },
  format: (value: string) => string,
): Promise<StudioStepResult> {
  const contact = needsContact(cfg.value) ? await loadContact(db, run.contact_id) : null;
  const value = fillTemplate(cfg.value ?? "", { vars: run.vars, contact });
  await saveVars(db, run, { ...run.vars, [cfg.save_as.trim()]: format(value) });
  return { kind: "next", next: cfg.next_node_key };
}

/**
 * Run one auto-advancing bot-studio block. Throws on unexpected errors;
 * the caller logs and fails the run.
 */
export async function runStudioNode(
  db: SupabaseClient,
  run: FlowRunRow,
  node: FlowNodeRow,
  now: Date = new Date(),
): Promise<StudioStepResult> {
  const cfg = node.config as Record<string, unknown>;
  switch (node.node_type) {
    case "send_template":
      return sendTemplate(db, run, cfg as unknown as SendTemplateNodeConfig);
    case "business_hours":
      return businessHours(cfg as unknown as BusinessHoursNodeConfig, now);
    case "switch":
      return switchNode(db, run, cfg as unknown as SwitchNodeConfig);
    case "assign_agent":
      return assignAgent(db, run, cfg as unknown as AssignAgentNodeConfig);
    case "close_conversation":
      return closeConversation(db, run, String(cfg.next_node_key ?? ""));
    case "set_field":
      return setField(db, run, cfg as unknown as SetFieldNodeConfig);
    case "http_request":
      return httpRequest(db, run, cfg as unknown as HttpRequestNodeConfig);
    case "ai_reply":
      return aiReply(db, run, cfg as unknown as AiReplyNodeConfig);
    case "send_location":
      return sendLocation(db, run, cfg as unknown as SendLocationNodeConfig);
    case "add_to_list":
      return addToList(db, run, cfg as unknown as AddToListNodeConfig);
    case "opt_out":
      return optOut(db, run, cfg as unknown as OptOutNodeConfig);
    case "format_date": {
      const c = cfg as unknown as FormatDateNodeConfig;
      return formatValue(db, run, c, (v) => formatDateValue(v, c.format, c.timezone, now));
    }
    case "format_phone": {
      const c = cfg as unknown as FormatPhoneNodeConfig;
      return formatValue(db, run, c, (v) => formatPhoneValue(v, c.dial_code, c.style));
    }
    default:
      return { kind: "fail", reason: `unknown_node_type:${node.node_type}` };
  }
}
