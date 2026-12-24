/**
 * Outgoing branches for the bot-studio blocks (migrations 063 and 068).
 *
 * The original node types keep their hand-written cases in edges.ts and
 * validate.ts; every newer type is described once here so the canvas,
 * the validator and the delete-cleanup all agree on where a block can
 * lead.
 */

export const STUDIO_NODE_TYPES = [
  "send_template",
  "delay",
  "business_hours",
  "switch",
  "assign_agent",
  "close_conversation",
  "set_field",
  "http_request",
  "ai_reply",
  "send_location",
  "wait_until",
  "add_to_list",
  "opt_out",
  "format_date",
  "format_phone",
] as const;

export type StudioNodeType = (typeof STUDIO_NODE_TYPES)[number];

export function isStudioNodeType(t: string): t is StudioNodeType {
  return (STUDIO_NODE_TYPES as readonly string[]).includes(t);
}

export interface StudioSlot {
  /** sourceHandle id on the canvas. */
  id: string;
  /** Short English label shown next to the handle / on the edge. */
  label: string;
  /** Key under Flows.builder.branches for a translated label (absent for switch cases, whose label is the user's own text). */
  labelKey?: string;
  /** Currently connected node_key ("" when not connected). */
  target: string;
  /** May be left unconnected without blocking activation. */
  optional?: boolean;
}

interface NodeLike {
  node_type: string;
  config: Record<string, unknown>;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

type SwitchCase = { id?: unknown; value?: unknown; next_node_key?: unknown };

function switchCases(cfg: Record<string, unknown>): SwitchCase[] {
  return Array.isArray(cfg.cases) ? (cfg.cases as SwitchCase[]) : [];
}

export function studioSlots(node: NodeLike): StudioSlot[] {
  const cfg = node.config ?? {};
  switch (node.node_type) {
    case "send_template":
    case "delay":
    case "assign_agent":
    case "close_conversation":
    case "set_field":
    case "send_location":
    case "wait_until":
    case "add_to_list":
    case "opt_out":
    case "format_date":
    case "format_phone":
      return [{ id: "next", label: "Next", labelKey: "next", target: str(cfg.next_node_key) }];
    case "business_hours":
      return [
        { id: "open", label: "Open", labelKey: "open", target: str(cfg.open_next) },
        { id: "closed", label: "Closed", labelKey: "closed", target: str(cfg.closed_next) },
      ];
    case "http_request":
      return [
        { id: "next", label: "Success", labelKey: "success", target: str(cfg.next_node_key) },
        { id: "failed", label: "Failed", labelKey: "failed", target: str(cfg.failure_next), optional: true },
      ];
    case "ai_reply":
      return [
        { id: "next", label: "Replied", labelKey: "replied", target: str(cfg.next_node_key) },
        { id: "handoff", label: "Can't answer", labelKey: "cantAnswer", target: str(cfg.handoff_next), optional: true },
      ];
    case "switch": {
      const slots: StudioSlot[] = switchCases(cfg)
        .filter((c) => str(c.id))
        .map((c) => ({
          id: `case:${str(c.id)}`,
          label: str(c.value) || "(empty)",
          target: str(c.next_node_key),
        }));
      slots.push({ id: "default", label: "Anything else", labelKey: "anythingElse", target: str(cfg.default_next) });
      return slots;
    }
    default:
      return [];
  }
}

/** Config patch for dragging `handle` on `node` to `targetKey`. */
export function studioConnect(
  node: NodeLike,
  handle: string,
  targetKey: string,
): Record<string, unknown> | null {
  const cfg = node.config ?? {};
  switch (node.node_type) {
    case "send_template":
    case "delay":
    case "assign_agent":
    case "close_conversation":
    case "set_field":
    case "send_location":
    case "wait_until":
    case "add_to_list":
    case "opt_out":
    case "format_date":
    case "format_phone":
      return handle === "next" ? { next_node_key: targetKey } : null;
    case "business_hours":
      if (handle === "open") return { open_next: targetKey };
      if (handle === "closed") return { closed_next: targetKey };
      return null;
    case "http_request":
      if (handle === "next") return { next_node_key: targetKey };
      if (handle === "failed") return { failure_next: targetKey };
      return null;
    case "ai_reply":
      if (handle === "next") return { next_node_key: targetKey };
      if (handle === "handoff") return { handoff_next: targetKey };
      return null;
    case "switch": {
      if (handle === "default") return { default_next: targetKey };
      if (!handle.startsWith("case:")) return null;
      const id = handle.slice("case:".length);
      const cases = switchCases(cfg);
      if (!cases.some((c) => c.id === id)) return null;
      return {
        cases: cases.map((c) => (c.id === id ? { ...c, next_node_key: targetKey } : c)),
      };
    }
    default:
      return null;
  }
}

const SINGLE_FIELDS = [
  "next_node_key",
  "open_next",
  "closed_next",
  "failure_next",
  "handoff_next",
  "default_next",
] as const;

/** Clears every reference to `deletedKey`; null when nothing pointed at it. */
export function studioUnlink(
  node: NodeLike,
  deletedKey: string,
): Record<string, unknown> | null {
  if (!isStudioNodeType(node.node_type)) return null;
  const cfg = node.config ?? {};
  let dirty = false;
  const next: Record<string, unknown> = { ...cfg };
  for (const f of SINGLE_FIELDS) {
    if (cfg[f] === deletedKey) {
      next[f] = "";
      dirty = true;
    }
  }
  if (node.node_type === "switch") {
    const cases = switchCases(cfg);
    if (cases.some((c) => c.next_node_key === deletedKey)) {
      next.cases = cases.map((c) =>
        c.next_node_key === deletedKey ? { ...c, next_node_key: "" } : c,
      );
      dirty = true;
    }
  }
  return dirty ? next : null;
}
