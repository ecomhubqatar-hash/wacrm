import {
  contactIdOf,
  MAX_ACTIONS,
  MAX_AFTER,
  MAX_NAME,
  MAX_PLANS,
  MAX_STEPS,
  MAX_WHEN,
  type AlertPlan,
  type AlertSettings,
  type AlertStep,
  type RuleAction,
  type RuleDraft,
} from './types'

/** The people, addresses and tags a workspace's rules may point at. */
export interface RuleTargets {
  memberIds: ReadonlySet<string>
  tagIds: ReadonlySet<string>
  contactIds: ReadonlySet<string>
}

/** Whether alerts can go to this person. Only members can be given a chat. */
function canAlert(to: string, targets: RuleTargets): boolean {
  const contact = contactIdOf(to)
  if (contact !== null) return targets.contactIds.has(contact)
  return to === 'manager' || to === 'owner' || targets.memberIds.has(to)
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
      if (type === 'assign' && contactIdOf(to) !== null) return null
      return canAlert(to, targets) ? { type, to } : null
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

const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,40}$/.test(value)

function parseStep(raw: unknown, targets: RuleTargets): AlertStep | null {
  const { id, after, to } = (raw ?? {}) as Record<string, unknown>
  const minutes = whole(after, 1, MAX_AFTER)
  if (!isId(id) || minutes === null || typeof to !== 'string') return null
  return to === 'assigned' || canAlert(to, targets) ? { id, after: minutes, to } : null
}

/** Null when anything is wrong, so a plan is never saved with a step missing. */
export function parsePlans(raw: unknown, targets: RuleTargets): AlertPlan[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PLANS) return null
  const plans: AlertPlan[] = []
  for (const item of raw) {
    const { id, audience, tag_id, steps } = (item ?? {}) as Record<string, unknown>
    if (!isId(id) || !Array.isArray(steps) || steps.length === 0 || steps.length > MAX_STEPS) {
      return null
    }
    if (audience !== 'all' && audience !== 'new' && audience !== 'tag') return null
    const tag = audience === 'tag' ? tag_id : null
    if (tag !== null && !(typeof tag === 'string' && targets.tagIds.has(tag))) return null
    const parsed = steps.map((step) => parseStep(step, targets))
    if (parsed.some((step) => step === null)) return null
    plans.push({
      id,
      audience,
      tag_id: tag,
      steps: (parsed as AlertStep[]).sort((a, b) => a.after - b.after),
    })
  }
  // Sent steps are remembered by id, and a chat follows one plan only.
  const ids = plans.flatMap((plan) => plan.steps.map((step) => step.id))
  const chats = plans.map((plan) => plan.tag_id ?? plan.audience)
  const unique = (list: string[]) => new Set(list).size === list.length
  return unique(ids) && unique(chats) ? plans : null
}

/**
 * Saved plans as they work today: the manager hears for a member who left,
 * and nobody has a tag that was deleted.
 */
export function currentPlans(plans: AlertPlan[], targets: RuleTargets): AlertPlan[] {
  return plans
    .filter((plan) => plan.tag_id === null || targets.tagIds.has(plan.tag_id))
    .map((plan) => ({
      ...plan,
      steps: plan.steps.map((step) =>
        step.to === 'assigned' || canAlert(step.to, targets) ? step : { ...step, to: 'manager' },
      ),
    }))
}

export function parseSettings(raw: unknown, targets: RuleTargets): AlertSettings | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as Record<string, unknown>

  const manager_id = b.manager_id ?? null
  if (manager_id !== null && !(typeof manager_id === 'string' && targets.memberIds.has(manager_id))) {
    return null
  }

  const plans = parsePlans(b.plans, targets)
  const work_start = whole(b.work_start, 0, 1439)
  const work_end = whole(b.work_end, 0, 1439)
  const daily_read_limit = whole(b.daily_read_limit, 1, 5000)
  if (
    plans === null ||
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

  const no_reply_on = b.no_reply_on === true
  if (no_reply_on && plans.length === 0) return null

  return {
    manager_id,
    no_reply_on,
    plans,
    hours_only,
    timezone: b.timezone,
    work_days: work_days.sort(),
    work_start,
    work_end,
    daily_read_limit,
  }
}
