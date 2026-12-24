import {
  MAX_ACTIONS,
  MAX_NAME,
  MAX_WHEN,
  type AlertSettings,
  type RuleAction,
  type RuleDraft,
} from './types'

/** The people and tags a workspace's rules may point at. */
export interface RuleTargets {
  memberIds: ReadonlySet<string>
  tagIds: ReadonlySet<string>
}

/** Null when any action is unknown or points outside the workspace. */
export function parseActions(raw: unknown, targets: RuleTargets): RuleAction[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ACTIONS) return null
  const out: RuleAction[] = []
  for (const item of raw) {
    const action = parseAction(item, targets)
    if (!action) return null
    if (!out.some((a) => JSON.stringify(a) === JSON.stringify(action))) out.push(action)
  }
  // A chat has one owner, so two "assign" actions would undo each other.
  return out.filter((a) => a.type === 'assign').length > 1 ? null : out
}

function parseAction(raw: unknown, targets: RuleTargets): RuleAction | null {
  if (!raw || typeof raw !== 'object') return null
  const { type, to, tag_id } = raw as { type?: unknown; to?: unknown; tag_id?: unknown }
  switch (type) {
    case 'assign':
    case 'notify':
      if (typeof to !== 'string') return null
      return to === 'manager' || to === 'owner' || targets.memberIds.has(to) ? { type, to } : null
    case 'tag':
      return typeof tag_id === 'string' && targets.tagIds.has(tag_id) ? { type, tag_id } : null
    case 'pause_ai':
      return { type }
    default:
      return null
  }
}

export function parseDraft(raw: unknown, targets: RuleTargets): RuleDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const body = raw as Record<string, unknown>
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const when_text = typeof body.when_text === 'string' ? body.when_text.trim() : ''
  if (!name || name.length > MAX_NAME || !when_text || when_text.length > MAX_WHEN) return null
  const actions = parseActions(body.actions, targets)
  return actions && { name, when_text, actions }
}

function whole(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null
}

function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export function parseSettings(raw: unknown, memberIds: ReadonlySet<string>): AlertSettings | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as Record<string, unknown>

  const manager_id = b.manager_id ?? null
  if (manager_id !== null && !(typeof manager_id === 'string' && memberIds.has(manager_id))) {
    return null
  }

  const no_reply_minutes = whole(b.no_reply_minutes, 1, 1440)
  const manager_after_minutes =
    b.manager_after_minutes === null ? null : whole(b.manager_after_minutes, 1, 1440)
  const work_start = whole(b.work_start, 0, 1439)
  const work_end = whole(b.work_end, 0, 1439)
  const daily_read_limit = whole(b.daily_read_limit, 1, 5000)
  if (
    no_reply_minutes === null ||
    (manager_after_minutes === null && b.manager_after_minutes !== null) ||
    work_start === null ||
    work_end === null ||
    daily_read_limit === null ||
    !isTimeZone(b.timezone) ||
    !Array.isArray(b.work_days)
  ) {
    return null
  }

  const work_days = [...new Set(b.work_days)].filter(
    (d): d is number => whole(d, 0, 6) !== null,
  )
  const hours_only = b.hours_only === true
  // "Only in working hours" with no working days would never alert.
  if (hours_only && work_days.length === 0) return null

  return {
    manager_id,
    no_reply_on: b.no_reply_on === true,
    no_reply_minutes,
    manager_after_minutes,
    hours_only,
    timezone: b.timezone,
    work_days: work_days.sort(),
    work_start,
    work_end,
    daily_read_limit,
  }
}
