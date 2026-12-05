// Working hours + away / holiday auto-reply (migration 063).
//
// Pure helpers so the webhook decision is unit-testable. Times are
// evaluated in the account's chosen time zone, not the server's.

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Weekday = (typeof WEEKDAYS)[number]

export interface DayHours {
  /** "HH:MM", 24-hour. */
  open: string
  /** "HH:MM", 24-hour. A close earlier than open runs past midnight. */
  close: string
}

export interface WorkingHours {
  timezone: string
  /** null (or missing) = closed all day. */
  days: Partial<Record<Weekday, DayHours | null>>
}

export interface AwaySettings {
  working_hours: WorkingHours | null
  away_message_enabled: boolean
  away_message: string | null
  holiday_message_enabled: boolean
  holiday_message: string | null
  holiday_dates: string[] | null
}

export const DEFAULT_WORKING_HOURS: WorkingHours = {
  timezone: 'Asia/Qatar',
  days: {
    sun: { open: '09:00', close: '18:00' },
    mon: { open: '09:00', close: '18:00' },
    tue: { open: '09:00', close: '18:00' },
    wed: { open: '09:00', close: '18:00' },
    thu: { open: '09:00', close: '18:00' },
    fri: null,
    sat: { open: '09:00', close: '18:00' },
  },
}

/** Don't send the away message to the same chat more often than this. */
export const AWAY_COOLDOWN_MS = 12 * 60 * 60 * 1000

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isValidTime(value: string): boolean {
  return TIME_RE.test(value)
}

function toMinutes(value: string): number | null {
  const m = TIME_RE.exec(value)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Weekday, minutes after midnight and ISO date of `now` in `timezone`. */
export function localParts(
  now: Date,
  timezone: string,
): { weekday: Weekday; minutes: number; date: string } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const parts: Record<string, string> = {}
  for (const p of fmt.formatToParts(now)) parts[p.type] = p.value
  const weekday = parts.weekday.toLowerCase().slice(0, 3) as Weekday
  const minutes = Number(parts.hour) * 60 + Number(parts.minute)
  return { weekday, minutes, date: `${parts.year}-${parts.month}-${parts.day}` }
}

function previousDay(day: Weekday): Weekday {
  const i = WEEKDAYS.indexOf(day)
  return WEEKDAYS[(i + WEEKDAYS.length - 1) % WEEKDAYS.length]
}

/** True when `now` falls inside the configured opening hours. */
export function isWithinWorkingHours(hours: WorkingHours, now: Date): boolean {
  const tz = isValidTimeZone(hours.timezone) ? hours.timezone : 'UTC'
  const { weekday, minutes } = localParts(now, tz)

  const today = hours.days[weekday]
  if (today) {
    const open = toMinutes(today.open)
    const close = toMinutes(today.close)
    if (open !== null && close !== null) {
      if (open === close) return true // open all day
      if (open < close && minutes >= open && minutes < close) return true
      if (open > close && minutes >= open) return true // runs past midnight
    }
  }

  // Yesterday's overnight shift spilling into this morning.
  const yesterday = hours.days[previousDay(weekday)]
  if (yesterday) {
    const open = toMinutes(yesterday.open)
    const close = toMinutes(yesterday.close)
    if (open !== null && close !== null && open > close && minutes < close) return true
  }
  return false
}

export function isHoliday(settings: AwaySettings, now: Date): boolean {
  const dates = settings.holiday_dates ?? []
  if (dates.length === 0) return false
  const tz = settings.working_hours && isValidTimeZone(settings.working_hours.timezone)
    ? settings.working_hours.timezone
    : 'UTC'
  return dates.includes(localParts(now, tz).date)
}

/**
 * Which auto-reply (if any) a new customer message should get right now.
 * Holiday wins over normal closed hours.
 */
export function pickAwayMessage(
  settings: AwaySettings,
  now: Date,
  lastSentAt: string | null,
): string | null {
  if (lastSentAt) {
    const last = Date.parse(lastSentAt)
    if (Number.isFinite(last) && now.getTime() - last < AWAY_COOLDOWN_MS) return null
  }

  if (settings.holiday_message_enabled && settings.holiday_message?.trim() && isHoliday(settings, now)) {
    return settings.holiday_message.trim()
  }

  if (
    settings.away_message_enabled &&
    settings.away_message?.trim() &&
    settings.working_hours &&
    !isWithinWorkingHours(settings.working_hours, now)
  ) {
    return settings.away_message.trim()
  }
  return null
}

/** Normalise untrusted JSON from the database into WorkingHours. */
export function parseWorkingHours(raw: unknown): WorkingHours | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as { timezone?: unknown; days?: unknown }
  const timezone = typeof obj.timezone === 'string' && isValidTimeZone(obj.timezone)
    ? obj.timezone
    : 'UTC'
  const days: WorkingHours['days'] = {}
  const rawDays = (obj.days && typeof obj.days === 'object' ? obj.days : {}) as Record<string, unknown>
  for (const d of WEEKDAYS) {
    const v = rawDays[d] as { open?: unknown; close?: unknown } | null | undefined
    if (
      v &&
      typeof v.open === 'string' &&
      typeof v.close === 'string' &&
      isValidTime(v.open) &&
      isValidTime(v.close)
    ) {
      days[d] = { open: v.open, close: v.close }
    } else {
      days[d] = null
    }
  }
  return { timezone, days }
}
