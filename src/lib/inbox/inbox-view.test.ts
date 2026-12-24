import { describe, expect, it } from "vitest";
import type { Conversation } from "@/types";
import {
  activeDetailCount,
  applyInboxView,
  countByStatus,
  DEFAULT_INBOX_VIEW,
  viewFromFilter,
  type InboxContext,
} from "./inbox-view";

const now = new Date("2026-12-24T15:00:00Z").getTime();
const ctx: InboxContext = { userId: "me", now, defaultNumberId: "n1" };

function conv(id: string, over: Partial<Conversation> = {}): Conversation {
  return {
    id,
    user_id: "u",
    contact_id: `c-${id}`,
    status: "open",
    unread_count: 0,
    last_message_at: "2026-12-24T14:00:00Z",
    created_at: "",
    updated_at: "",
    ...over,
  };
}

const chats = [
  conv("mine", { assigned_agent_id: "me", unread_count: 2 }),
  conv("theirs", { assigned_agent_id: "other", whatsapp_config_id: "n2" }),
  conv("free"),
  conv("free-closed", { status: "closed", last_message_at: "2026-11-01T10:00:00Z" }),
  conv("insta", { channel: "instagram", assigned_agent_id: "me" }),
];
const ids = (list: Conversation[]) => list.map((c) => c.id);
const view = (over = {}) => ({ ...DEFAULT_INBOX_VIEW, ...over });

describe("applyInboxView", () => {
  it("shows every chat by default", () => {
    expect(ids(applyInboxView(chats, view(), ctx))).toEqual(ids(chats));
  });

  it("splits by whose chat it is", () => {
    expect(ids(applyInboxView(chats, view({ scope: "mine" }), ctx))).toEqual(["mine", "insta"]);
    expect(ids(applyInboxView(chats, view({ scope: "unassigned" }), ctx))).toEqual(["free", "free-closed"]);
  });

  it("shows nothing under My chats until the user is known", () => {
    expect(applyInboxView(chats, view({ scope: "mine" }), { ...ctx, userId: null })).toEqual([]);
  });

  it("counts a chat with no number as the default number, never a social chat", () => {
    expect(ids(applyInboxView(chats, view({ channel: "number:n1" }), ctx))).toEqual(["mine", "free", "free-closed"]);
    expect(ids(applyInboxView(chats, view({ channel: "number:n2" }), ctx))).toEqual(["theirs"]);
    expect(ids(applyInboxView(chats, view({ channel: "instagram" }), ctx))).toEqual(["insta"]);
  });

  it("filters by date and member", () => {
    expect(ids(applyInboxView(chats, view({ dateRange: "7d" }), ctx))).not.toContain("free-closed");
    expect(ids(applyInboxView(chats, view({ memberId: "other" }), ctx))).toEqual(["theirs"]);
  });
});

describe("countByStatus", () => {
  it("matches what picking that status would show", () => {
    const counts = countByStatus(chats, view(), "unassigned", ctx);
    expect(counts).toMatchObject({ all: 2, open: 1, closed: 1, unread: 0 });
  });
});

describe("viewFromFilter", () => {
  it("keeps the old unassigned link meaning open and unassigned", () => {
    expect(ids(applyInboxView(chats, viewFromFilter("unassigned"), ctx))).toEqual(["free"]);
  });
});

it("counts only the detail filters that are on", () => {
  expect(activeDetailCount(view({ status: "open", scope: "mine" }))).toBe(0);
  expect(activeDetailCount(view({ tagIds: ["a", "b"], dateRange: "today" }))).toBe(2);
});
