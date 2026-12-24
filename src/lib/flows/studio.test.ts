import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeTables } from "./fake-db.test-helper";

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  sendText: vi.fn(async () => ({ whatsapp_message_id: "wamid.text" })),
  sendTemplate: vi.fn(async () => ({ whatsapp_message_id: "wamid.tpl" })),
}));

vi.mock("./admin-client", async () => {
  const { createFakeDb } = await import("./fake-db.test-helper");
  return { supabaseAdmin: () => createFakeDb(h.tables as FakeTables) };
});

vi.mock("./meta-send", () => ({
  engineSendText: h.sendText,
  engineSendMedia: vi.fn(async () => ({ whatsapp_message_id: "wamid.media" })),
  engineSendInteractiveButtons: vi.fn(async () => ({ whatsapp_message_id: "wamid.b" })),
  engineSendInteractiveList: vi.fn(async () => ({ whatsapp_message_id: "wamid.l" })),
}));

vi.mock("@/lib/automations/meta-send", () => ({
  engineSendTemplate: h.sendTemplate,
}));

import {
  dispatchInboundToFlows,
  isFirstMessageOfDay,
  pickEntryFlow,
  resumeDueDelays,
} from "./engine";
import {
  delayMs,
  fillTemplate,
  pickSwitchCase,
  readJsonPath,
} from "./studio-exec";
import { studioConnect, studioSlots, studioUnlink } from "./branches";
import { validateFlowForActivation } from "./validate";
import type { FlowRow, ParsedInbound } from "./types";

const text = (t: string, id = "wamid.in"): ParsedInbound => ({
  kind: "text",
  text: t,
  meta_message_id: id,
});

function flow(over: Partial<FlowRow> & { id: string }): FlowRow {
  return {
    account_id: "acct-1",
    user_id: "u-1",
    name: over.id,
    status: "active",
    trigger_type: "keyword",
    trigger_config: {},
    entry_node_id: "n1",
    fallback_policy: {},
    created_at: "2026-01-01T00:00:00Z",
    ...over,
  } as FlowRow;
}

describe("pickEntryFlow", () => {
  const kw = flow({ id: "kw", trigger_type: "keyword", trigger_config: { keywords: ["price"] } });
  const catchAll = flow({ id: "catch", trigger_type: "no_keyword_match" });
  const daily = flow({ id: "daily", trigger_type: "first_daily_message" });
  const reopened = flow({ id: "reopen", trigger_type: "conversation_reopened" });
  const welcome = flow({ id: "welcome", trigger_type: "first_inbound_message" });
  const now = new Date("2026-12-05T10:00:00Z");

  it("prefers a keyword over every other start", () => {
    const got = pickEntryFlow([catchAll, daily, welcome, kw], text("price?"), {
      isFirstInbound: true,
      previousInboundAt: null,
      now,
    });
    expect(got?.id).toBe("kw");
  });

  it("falls back to the catch-all bot when nothing else fits", () => {
    const got = pickEntryFlow([catchAll, kw], text("hello"), {
      isFirstInbound: false,
      previousInboundAt: "2026-12-05T09:00:00Z",
      now,
    });
    expect(got?.id).toBe("catch");
  });

  it("starts the daily bot only on the first message of the day", () => {
    const flows = [daily];
    expect(
      pickEntryFlow(flows, text("hi"), {
        isFirstInbound: false,
        previousInboundAt: "2026-12-05T08:00:00Z",
        now,
      }),
    ).toBeNull();
    expect(
      pickEntryFlow(flows, text("hi"), {
        isFirstInbound: false,
        previousInboundAt: "2026-12-04T08:00:00Z",
        now,
      })?.id,
    ).toBe("daily");
  });

  it("starts the reopened bot when a closed chat comes back", () => {
    const got = pickEntryFlow([catchAll, reopened], text("hi"), {
      isFirstInbound: false,
      previousInboundAt: "2026-12-05T09:00:00Z",
      wasReopened: true,
      now,
    });
    expect(got?.id).toBe("reopen");
  });

  it("respects the per-number filter", () => {
    const onlyB = flow({
      id: "b-only",
      trigger_type: "no_keyword_match",
      trigger_config: { channel_ids: ["num-b"] },
    });
    expect(
      pickEntryFlow([onlyB], text("x"), { isFirstInbound: false, whatsappConfigId: "num-a" }),
    ).toBeNull();
    expect(
      pickEntryFlow([onlyB], text("x"), { isFirstInbound: false, whatsappConfigId: "num-b" })?.id,
    ).toBe("b-only");
  });
});

describe("pickEntryFlow with ads and chat events", () => {
  const ad = flow({ id: "ad", trigger_type: "message_from_ad" });
  const adLead = flow({ id: "ad-lead", trigger_type: "lead_from_ad" });
  const kw = flow({ id: "kw", trigger_type: "keyword", trigger_config: { keywords: ["price"] } });
  const lead = flow({ id: "lead", trigger_type: "new_contact" });
  const opened = flow({ id: "opened", trigger_type: "conversation_opened" });
  const any = flow({ id: "any", trigger_type: "any_message" });
  const closed = flow({ id: "closed", trigger_type: "conversation_closed" });
  const hook = flow({ id: "hook", trigger_type: "webhook" });
  const all = [any, opened, lead, kw, ad, adLead, closed, hook];

  it("an ad beats a keyword, and new people get the ad's lead bot", () => {
    const msg = text("price?");
    expect(pickEntryFlow(all, msg, { isFirstInbound: true, fromAd: true })?.id).toBe("ad-lead");
    expect(pickEntryFlow(all, msg, { isFirstInbound: false, fromAd: true })?.id).toBe("ad");
    expect(pickEntryFlow(all, msg, { isFirstInbound: true })?.id).toBe("kw");
  });

  it("then new customers, then opened chats, then any message", () => {
    const msg = text("hi");
    const base = { isFirstInbound: false };
    expect(pickEntryFlow(all, msg, { ...base, isNewContact: true, isNewConversation: true })?.id).toBe("lead");
    expect(pickEntryFlow(all, msg, { ...base, isNewConversation: true })?.id).toBe("opened");
    expect(pickEntryFlow(all, msg, { ...base, wasReopened: true })?.id).toBe("opened");
    expect(pickEntryFlow(all, msg, base)?.id).toBe("any");
    expect(pickEntryFlow([closed, hook], msg, base)).toBeNull();
  });
});

describe("isFirstMessageOfDay", () => {
  it("uses the Qatar calendar day by default", () => {
    // 20:30 UTC on the 4th is already 23:30 on the 4th in Qatar;
    // 21:30 UTC is 00:30 on the 5th.
    const f = flow({ id: "d", trigger_type: "first_daily_message" });
    expect(isFirstMessageOfDay("2026-12-04T20:30:00Z", new Date("2026-12-04T21:30:00Z"), f)).toBe(true);
    expect(isFirstMessageOfDay("2026-12-04T21:10:00Z", new Date("2026-12-04T21:30:00Z"), f)).toBe(false);
  });
});

describe("studio helpers", () => {
  it("delayMs clamps to 1 minute … 30 days", () => {
    expect(delayMs({ amount: 2, unit: "hours" })).toBe(2 * 3_600_000);
    expect(delayMs({ amount: 0, unit: "hours" })).toBe(60_000);
    expect(delayMs({ amount: 90, unit: "days" })).toBe(30 * 86_400_000);
  });

  it("pickSwitchCase matches case-insensitively, first case wins", () => {
    const cfg = {
      operator: "contains" as const,
      cases: [
        { id: "a", value: "Order", next_node_key: "orders" },
        { id: "b", value: "order status", next_node_key: "status" },
      ],
    };
    expect(pickSwitchCase(cfg, "my ORDER status")?.next_node_key).toBe("orders");
    expect(pickSwitchCase({ ...cfg, operator: "equals" }, "order status")?.id).toBe("b");
    expect(pickSwitchCase(cfg, undefined)).toBeNull();
  });

  it("readJsonPath walks objects and arrays", () => {
    const data = { data: { items: [{ status: "shipped" }] } };
    expect(readJsonPath(data, "data.items.0.status")).toBe("shipped");
    expect(readJsonPath(data, "data.nope.x")).toBeUndefined();
  });

  it("fillTemplate fills vars and contact fields, escaping for JSON", () => {
    const scope = { vars: { order: 'A"1' }, contact: { name: "Sara" } };
    expect(fillTemplate("Hi {{contact.name}}, order {{vars.order}}", scope)).toBe('Hi Sara, order A"1');
    expect(fillTemplate('{"o":"{{vars.order}}"}', scope, true)).toBe('{"o":"A\\"1"}');
  });

  it("switch slots connect and unlink", () => {
    const node = {
      node_type: "switch",
      config: { cases: [{ id: "c1", value: "yes", next_node_key: "" }], default_next: "" },
    };
    expect(studioSlots(node).map((s) => s.id)).toEqual(["case:c1", "default"]);
    const patch = studioConnect(node, "case:c1", "n9");
    const linked = { ...node, config: { ...node.config, ...patch } };
    expect(studioSlots(linked)[0].target).toBe("n9");
    const unlinked = { ...linked, config: { ...linked.config, ...studioUnlink(linked, "n9") } };
    expect(studioSlots(unlinked)[0].target).toBe("");
  });
});

describe("validation of new blocks", () => {
  const base = { name: "Bot", trigger_type: "no_keyword_match" as const, trigger_config: {}, entry_node_id: "s" };

  it("flags unconnected required paths and missing settings", () => {
    const issues = validateFlowForActivation(base, [
      { node_key: "s", node_type: "start", config: { next_node_key: "h" } },
      { node_key: "h", node_type: "business_hours", config: { timezone: "Asia/Qatar", days: {}, open_next: "e", closed_next: "" } },
      { node_key: "e", node_type: "end", config: {} },
    ]);
    expect(issues.some((i) => i.node_key === "h" && i.field === "closed")).toBe(true);
  });

  it("accepts a complete studio flow", () => {
    const issues = validateFlowForActivation(base, [
      { node_key: "s", node_type: "start", config: { next_node_key: "w" } },
      { node_key: "w", node_type: "delay", config: { amount: 2, unit: "hours", next_node_key: "t" } },
      { node_key: "t", node_type: "send_template", config: { template_name: "follow_up", next_node_key: "x" } },
      {
        node_key: "x",
        node_type: "http_request",
        config: { method: "POST", url: "https://example.com/hook", next_node_key: "e" },
      },
      { node_key: "e", node_type: "end", config: {} },
    ]);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("delay block end to end", () => {
  beforeEach(() => {
    h.sendText.mockClear();
    h.sendTemplate.mockClear();
    h.tables = {
      flows: [
        {
          ...flow({ id: "f1", trigger_type: "keyword", trigger_config: { keywords: ["hi"] }, entry_node_id: "hello" }),
        },
      ],
      flow_nodes: [
        { flow_id: "f1", node_key: "hello", node_type: "send_message", config: { text: "Hello", next_node_key: "wait" } },
        { flow_id: "f1", node_key: "wait", node_type: "delay", config: { amount: 1, unit: "hours", next_node_key: "tpl" } },
        { flow_id: "f1", node_key: "tpl", node_type: "send_template", config: { template_name: "follow_up", next_node_key: "bye" } },
        { flow_id: "f1", node_key: "bye", node_type: "end", config: {} },
      ],
      flow_runs: [],
      flow_run_events: [],
    };
  });

  it("parks on the wait, ignores replies meanwhile, then resumes from the cron", async () => {
    const res = await dispatchInboundToFlows({
      accountId: "acct-1",
      userId: "u-1",
      contactId: "ct-1",
      conversationId: "cv-1",
      message: text("hi"),
      isFirstInboundMessage: false,
    });
    expect(res.consumed).toBe(true);
    expect(h.sendText).toHaveBeenCalledTimes(1);
    const run = h.tables.flow_runs[0];
    expect(run.current_node_key).toBe("wait");
    expect(run.resume_at).toBeTruthy();

    // A reply during the wait is left for automations / AI.
    const during = await dispatchInboundToFlows({
      accountId: "acct-1",
      userId: "u-1",
      contactId: "ct-1",
      conversationId: "cv-1",
      message: text("hello?", "wamid.2"),
      isFirstInboundMessage: false,
    });
    expect(during.consumed).toBe(false);
    expect(run.status).toBe("active");

    // Not due yet.
    expect(await resumeDueDelays(new Date())).toBe(0);
    expect(h.sendTemplate).not.toHaveBeenCalled();

    // Due.
    const later = new Date(Date.now() + 2 * 3_600_000);
    expect(await resumeDueDelays(later)).toBe(1);
    expect(h.sendTemplate).toHaveBeenCalledTimes(1);
    expect(run.status).toBe("completed");
    expect(run.resume_at).toBeNull();

    // A second cron tick does nothing.
    expect(await resumeDueDelays(later)).toBe(0);
  });
});
