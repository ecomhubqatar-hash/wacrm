/**
 * Date and clock helpers for the "Wait till", "Format date" blocks.
 * Pure, so they are unit tested without a database.
 */

import {
  WEEKDAYS,
  isValidTime,
  isValidTimeZone,
  localParts,
  type Weekday,
} from "@/lib/inbox/working-hours";
import type { WaitUntilNodeConfig } from "./types";

const DEFAULT_TIMEZONE = "Asia/Qatar";
const DAY_MS = 86_400_000;

function zone(tz: string | undefined): string {
  return tz && isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

/** The instant a wall clock in `tz` shows this date and time. */
export function zonedTime(
  year: number,
  month: number,
  day: number,
  minutes: number,
  tz: string,
): Date {
  const wall = Date.UTC(year, month - 1, day) + minutes * 60_000;
  let instant = wall;
  // Two passes settle the offset even next to a clock change.
  for (let i = 0; i < 2; i += 1) {
    const shown = localParts(new Date(instant), tz);
    const [y, m, d] = shown.date.split("-").map(Number);
    instant += wall - (Date.UTC(y, m - 1, d) + shown.minutes * 60_000);
  }
  return new Date(instant);
}

/** Next moment after `now` when it is `time` on one of the chosen days. */
export function nextWaitUntil(
  cfg: Pick<WaitUntilNodeConfig, "time" | "days" | "timezone">,
  now: Date,
): Date {
  const tz = zone(cfg.timezone);
  const [hours, mins] = (isValidTime(cfg.time) ? cfg.time : "09:00").split(":").map(Number);
  const picked = (cfg.days ?? []).filter((d): d is Weekday =>
    (WEEKDAYS as readonly string[]).includes(d),
  );
  const [y, m, d] = localParts(now, tz).date.split("-").map(Number);
  for (let offset = 0; offset <= 7; offset += 1) {
    const at = zonedTime(y, m, d + offset, hours * 60 + mins, tz);
    if (at.getTime() <= now.getTime()) continue;
    if (picked.length === 0 || picked.includes(localParts(at, tz).weekday)) return at;
  }
  return new Date(now.getTime() + DAY_MS);
}

export const DATE_FORMATS = [
  "DD/MM/YYYY",
  "D MMM YYYY",
  "D MMMM YYYY",
  "dddd, D MMMM",
  "YYYY-MM-DD",
  "HH:mm",
  "h:mm A",
  "DD/MM/YYYY HH:mm",
] as const;

/**
 * Read a date a person or another system wrote. Day comes before month
 * in slashed dates, as everywhere in the Gulf and India. A date without
 * a time zone is taken to be in `tz`. Null when it isn't a date.
 */
export function parseLooseDate(value: string, tz: string): Date | null {
  const text = value.trim();
  if (!text) return null;

  const time = String.raw`(?:[T ,]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?)?$`;
  const ymd = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})` + time, "i").exec(text);
  const dmy = new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})` + time, "i").exec(text);
  const hit = ymd ?? dmy;
  if (hit) {
    const year = Number(ymd ? hit[1] : hit[3]);
    const month = Number(hit[2]);
    const day = Number(ymd ? hit[3] : hit[1]);
    let hour = Number(hit[4] ?? 0);
    const half = hit[6]?.toLowerCase();
    if (half === "pm" && hour < 12) hour += 12;
    if (half === "am" && hour === 12) hour = 0;
    const minute = Number(hit[5] ?? 0);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    if (hour > 23 || minute > 59) return null;
    return zonedTime(year, month, day, hour * 60 + minute, tz);
  }

  if (/^\d{10}$/.test(text)) return new Date(Number(text) * 1000);
  if (/^\d{13}$/.test(text)) return new Date(Number(text));
  // Anything else must carry its own zone, or the server's would be used.
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export function formatDateAs(date: Date, format: string, tz: string): string {
  const timeZone = zone(tz);
  const part = (options: Intl.DateTimeFormatOptions, type: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, ...options })
      .formatToParts(date)
      .find((p) => p.type === type)?.value ?? "";
  const { date: iso, minutes } = localParts(date, timeZone);
  const [year, month, day] = iso.split("-");
  const hour = Math.floor(minutes / 60);
  const two = (n: number) => String(n).padStart(2, "0");
  const tokens: Record<string, () => string> = {
    YYYY: () => year,
    MMMM: () => part({ month: "long" }, "month"),
    MMM: () => part({ month: "short" }, "month"),
    MM: () => month,
    dddd: () => part({ weekday: "long" }, "weekday"),
    DD: () => day,
    D: () => String(Number(day)),
    HH: () => two(hour),
    h: () => String(hour % 12 || 12),
    mm: () => two(minutes % 60),
    A: () => (hour < 12 ? "AM" : "PM"),
  };
  return format.replace(/YYYY|MMMM|MMM|MM|dddd|DD|D|HH|h|mm|A/g, (token) => tokens[token]());
}

/**
 * What the "Format date" block saves. Text that isn't a date is passed
 * through untouched, so a customer's odd answer is never lost.
 */
export function formatDateValue(value: string, format: string, timezone: string, now: Date): string {
  const tz = zone(timezone);
  const date = value.trim() ? parseLooseDate(value, tz) : now;
  return date ? formatDateAs(date, format || DATE_FORMATS[0], tz) : value;
}
