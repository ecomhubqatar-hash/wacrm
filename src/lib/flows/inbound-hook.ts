/**
 * Reads what another system sends to a bot's own address
 * (/api/flows/hook/<token>): who the customer is, and the values the bot
 * can use as {{vars.x}}. Pure, for tests.
 */

import { DIAL_CODES, toInternationalPhone } from "@/lib/broadcast-lists/import-sheet";
import { readJsonPath } from "./studio-exec";
import type { WebhookTriggerConfig } from "./types";

const MAX_VARS = 60;
const MAX_VALUE_LENGTH = 1000;
const MAX_DEPTH = 3;

const asText = (v: unknown): string =>
  typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";

/** { order: { id: 7 } } → { order_id: "7" } */
export function flattenVars(data: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (value: unknown, prefix: string, depth: number) => {
    if (value === null || value === undefined) return;
    if (typeof value === "object") {
      if (depth >= MAX_DEPTH) return;
      for (const [key, inner] of Object.entries(value)) {
        const name = key.trim().replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
        if (name) walk(inner, prefix ? `${prefix}_${name}` : name, depth + 1);
      }
      return;
    }
    if (!prefix || Object.keys(out).length >= MAX_VARS) return;
    out[prefix] = String(value).slice(0, MAX_VALUE_LENGTH);
  };
  walk(data, "", 0);
  return out;
}

export function readHookBody(
  body: unknown,
  cfg: Partial<WebhookTriggerConfig>,
): { phone: string | null; name: string | null; vars: Record<string, string> } {
  const country = DIAL_CODES.find((c) => c.code === cfg.dial_code) ?? DIAL_CODES[0];
  const rawPhone = asText(readJsonPath(body, cfg.phone_path?.trim() || "phone"));
  return {
    phone: rawPhone ? toInternationalPhone(rawPhone, country) : null,
    name: asText(readJsonPath(body, cfg.name_path?.trim() || "name")).slice(0, 200) || null,
    vars: flattenVars(body),
  };
}
