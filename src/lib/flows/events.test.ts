import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeTables } from "./fake-db.test-helper";

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  sendText: vi.fn<(input: { text: string }) => Promise<{ whatsapp_message_id: string }>>(async () => ({
    whatsapp_message_id: "wamid.text",
  })),
  sendLocation: vi.fn<(input: object) => Promise<{ whatsapp_message_id: string }>>(async () => ({
    whatsapp_message_id: "wamid.loc",
  })),
}));

vi.mock("./admin-client", async () => {
  const { createFakeDb } = await import("./fake-db.test-helper");
  return { supabaseAdmin: () => createFakeDb(h.tables as FakeTables) };
});
vi.mock("./meta-send", () => ({
  engineSendText: h.sendText,
  engineSendLocation: h.sendLocation,
  engineSendMedia: vi.fn(),
  engineSendInteractiveButtons: vi.fn(),
  engineSendInteractiveList: vi.fn(),
}));
vi.mock("@/lib/automations/meta-send", () => ({ engineSendTemplate: vi.fn() }));

import { resumeDueDelays } from "./engine";
import { drainFlowEvents, flowWantsEvent } from "./events";

const NOW = new Date("2026-12-24T10:00:00.000Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

function bot(id: string, trigger_type: string, steps: Record<string, unknown>[], over = {}) {
  h.tables.flows.push({
    id,
    account_id: "acct-1",
    user_id: "u-1",
    name: id,
    status: "active",
    trigger_type,
    trigger_config: {},
    entry_node_id: "n0",
    fallback_policy: {},
    created_at: "2026-01-01T00:00:00Z",
    ...over,
  });
  [...steps, { node_type: "end", config: {} }].forEach((step, i) => {
    h.tables.flow_nodes.push({
      id: `${id}-n${i}`,
      flow_id: id,
      node_key: `n${i}`,
      ...step,
      config: { ...(step.config as object), next_node_key: `n${i + 1}` },
    });
  });
}

const say = (text: string) => ({ node_type: "send_message", config: { text } });

function event(event_type: string, over = {}) {
  const row = {
    id: `ev-${h.tables.flow_events.length}`,
    account_id: "acct-1",
    contact_id: "ct-1",
    conversation_id: "cv-1",
    event_type,
    payload: {},
    created_at: ago(1),
    processed_at: null,
    ...over,
  };
  h.tables.flow_events.push(row);
  return row;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.tables = {
    flows: [],
    flow_nodes: [],
    flow_runs: [],
    flow_run_events: [],
    flow_events: [],
    broadcast_lists: [{ id: "list-1", account_id: "acct-1" }],
    broadcast_list_members: [],
    contacts: [{ id: "ct-1", account_id: "acct-1", name: "Sara", phone: "5550 0101" }],
    conversations: [
      { id: "cv-1", account_id: "acct-1", contact_id: "ct-1", channel: "whatsapp", whatsapp_config_id: "num-a" },
    ],
  };
});

describe("flowWantsEvent", () => {
  it("narrows by field and by template when one is picked", () => {
    const changed = { event_type: "contact_field_changed" as const, payload: { field: "email" } };
    const flow = (config: Record<string, unknown>) => ({
      trigger_type: "contact_field_changed" as const,
      trigger_config: config,
    });
    expect(flowWantsEvent(flow({}), changed)).toBe(true);
    expect(flowWantsEvent(flow({ field: "email" }), changed)).toBe(true);
    expect(flowWantsEvent(flow({ field: "name" }), changed)).toBe(false);
    const delivered = { event_type: "template_delivered" as const, payload: { template_name: "eid" } };
    expect(
      flowWantsEvent(
        { trigger_type: "template_delivered", trigger_config: { template_name: "other" } },
        delivered,
      ),
    ).toBe(false);
  });
});

describe("drainFlowEvents", () => {
  it("starts the matching bot once, with the event's value saved", async () => {
    bot("thanks", "contact_field_changed", [say("Email is now {{vars.new_value}}")]);
    event("contact_field_changed", { payload: { field: "email", value: "sara@example.com" } });

    expect(await drainFlowEvents(NOW)).toBe(1);
    expect(await drainFlowEvents(NOW)).toBe(0);
    expect(h.sendText).toHaveBeenCalledTimes(1);
    expect(h.sendText.mock.calls[0][0].text).toBe("Email is now sara@example.com");
  });

  it("stays quiet when a bot was talking to the customer since the event", async () => {
    bot("thanks", "conversation_closed", [say("Thank you")]);
    h.tables.flow_runs.push({
      id: "r-old",
      account_id: "acct-1",
      contact_id: "ct-1",
      status: "completed",
      ended_at: ago(0.5),
    });
    event("conversation_closed");
    expect(await drainFlowEvents(NOW)).toBe(0);
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.tables.flow_events[0].processed_at).toBe(NOW.toISOString());
  });

  it("starts when the customer's last bot ended before the event", async () => {
    bot("thanks", "conversation_closed", [say("Thank you")]);
    h.tables.flow_runs.push({
      id: "r-old",
      account_id: "acct-1",
      contact_id: "ct-1",
      status: "completed",
      ended_at: ago(5),
    });
    event("conversation_closed");
    expect(await drainFlowEvents(NOW)).toBe(1);
  });

  it("starts nothing for a client whose workspace is closed", async () => {
    bot("thanks", "conversation_closed", [say("Thank you")]);
    h.tables.account_plans = [{ account_id: "acct-1", status: "locked", paid_until: null }];
    event("conversation_closed");
    expect(await drainFlowEvents(NOW)).toBe(0);
    expect(h.sendText).not.toHaveBeenCalled();
  });

  it("drops events that are too old, on another number, or on another platform", async () => {
    bot("thanks", "conversation_closed", [say("Thank you")], {
      trigger_config: { channel_ids: ["num-b"] },
    });
    event("conversation_closed");
    expect(await drainFlowEvents(NOW)).toBe(0);

    h.tables.flows[0].trigger_config = {};
    event("conversation_closed", { created_at: ago(61) });
    expect(await drainFlowEvents(NOW)).toBe(0);

    h.tables.conversations[0].channel = "instagram";
    event("conversation_closed");
    expect(await drainFlowEvents(NOW)).toBe(0);
    expect(h.sendText).not.toHaveBeenCalled();
  });
});

describe("blocks from migration 068", () => {
  it("adds to a list once, opts out, formats a number and sends a pin", async () => {
    bot("all", "conversation_closed", [
      { node_type: "add_to_list", config: { mode: "add", list_id: "list-1" } },
      { node_type: "add_to_list", config: { mode: "add", list_id: "list-1" } },
      { node_type: "opt_out", config: { mode: "stop" } },
      {
        node_type: "format_phone",
        config: { value: "{{contact.phone}}", dial_code: "974", style: "plus", save_as: "mobile" },
      },
      { node_type: "send_location", config: { latitude: "25.2854", longitude: "51.531", name: "Shop" } },
      say("Call {{vars.mobile}}"),
    ]);
    event("conversation_closed");
    expect(await drainFlowEvents(NOW)).toBe(1);

    expect(h.tables.broadcast_list_members).toHaveLength(1);
    expect(h.tables.contacts[0].opted_out_at).toEqual(expect.any(String));
    expect(h.sendLocation.mock.calls[0][0]).toMatchObject({ latitude: 25.2854, longitude: 51.531, name: "Shop" });
    expect(h.sendText.mock.calls[0][0].text).toBe("Call +97455500101");
  });

  it("never touches a list of another account", async () => {
    h.tables.broadcast_lists[0].account_id = "acct-2";
    bot("all", "conversation_closed", [
      { node_type: "add_to_list", config: { mode: "add", list_id: "list-1" } },
      say("Done"),
    ]);
    event("conversation_closed");
    await drainFlowEvents(NOW);
    expect(h.tables.broadcast_list_members).toHaveLength(0);
    expect(h.sendText).toHaveBeenCalledTimes(1);
  });

  it("holds the bot at Wait till and carries on when the time comes", async () => {
    bot("later", "conversation_closed", [
      { node_type: "wait_until", config: { time: "09:00", days: [], timezone: "Asia/Qatar" } },
      say("Good morning"),
    ]);
    event("conversation_closed");
    await drainFlowEvents(NOW);
    expect(h.sendText).not.toHaveBeenCalled();
    const run = h.tables.flow_runs[0];
    expect(Date.parse(String(run.resume_at))).toBeGreaterThan(NOW.getTime());

    await resumeDueDelays(new Date(Date.parse(String(run.resume_at)) - 60_000));
    expect(h.sendText).not.toHaveBeenCalled();
    await resumeDueDelays(new Date(Date.parse(String(run.resume_at)) + 1000));
    expect(h.sendText).toHaveBeenCalledTimes(1);
  });
});
