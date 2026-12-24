// Rules the AI checks new messages against, and no-reply alerts.
// Tables: migrations 071 and 076.

/**
 * Who an action is for: the workspace's manager or owner, a member's user
 * id, or `email:` and the id of an address outside the team.
 */
export type RulePerson = 'manager' | 'owner' | (string & {})

const EMAIL_PREFIX = 'email:'
export const contactPerson = (id: string): RulePerson => `${EMAIL_PREFIX}${id}`
/** The address's id, or null when the person isn't an address. */
export const contactIdOf = (person: RulePerson): string | null =>
  person.startsWith(EMAIL_PREFIX) ? person.slice(EMAIL_PREFIX.length) : null

/** An address outside the team that alerts can go to, once confirmed. */
export interface AlertContact {
  id: string
  name: string
  email: string
  status: 'pending' | 'confirmed' | 'stopped'
}

export type RuleAction =
  | { type: 'assign'; to: RulePerson }
  | { type: 'notify'; to: RulePerson }
  | { type: 'tag'; tag_id: string }
  | { type: 'pause_ai' }

/** paused: off. suggest: a person decides. auto: done straight away. */
export type RuleStatus = 'paused' | 'suggest' | 'auto'
export const RULE_STATUSES: readonly RuleStatus[] = ['paused', 'suggest', 'auto']

export interface AiRule {
  id: string
  name: string
  when_text: string
  actions: RuleAction[]
  status: RuleStatus
}

/** What a person can edit. `id` and `status` are handled separately. */
export type RuleDraft = Pick<AiRule, 'name' | 'when_text' | 'actions'>

export type RuleEventStatus = 'suggested' | 'done' | 'failed' | 'dismissed'

export interface AiRuleEvent {
  id: string
  conversation_id: string
  contact_id: string | null
  rule_name: string
  actions: RuleAction[]
  reason: string
  summary: string
  status: RuleEventStatus
  created_at: string
}

/** One alert while a customer waits. */
export interface AlertStep {
  id: string
  /** Minutes since the customer wrote. */
  after: number
  /** 'assigned' is whoever has the chat, else the manager. */
  to: 'assigned' | RulePerson
}

/** new: customers nobody has ever answered. */
export type AlertAudience = 'all' | 'new' | 'tag'

/**
 * The steps for some chats. A chat follows one plan: its tag's, else new
 * leads', else everybody's.
 */
export interface AlertPlan {
  id: string
  audience: AlertAudience
  /** Set only for 'tag'. */
  tag_id: string | null
  steps: AlertStep[]
}

export interface AlertSettings {
  manager_id: string | null
  no_reply_on: boolean
  plans: AlertPlan[]
  hours_only: boolean
  timezone: string
  /** 0 = Sunday. */
  work_days: number[]
  /** Minutes after midnight. An end before the start runs past midnight. */
  work_start: number
  work_end: number
  daily_read_limit: number
}

export const SETTINGS_COLUMNS =
  'manager_id, no_reply_on, plans, hours_only, timezone, work_days, work_start, work_end, daily_read_limit'

/** For a workspace that hasn't saved any. */
export const DEFAULT_SETTINGS: AlertSettings = {
  manager_id: null,
  no_reply_on: false,
  plans: [
    {
      id: 'p1',
      audience: 'all',
      tag_id: null,
      steps: [
        { id: 's1', after: 15, to: 'assigned' },
        { id: 's2', after: 30, to: 'manager' },
      ],
    },
  ],
  hours_only: false,
  timezone: 'Asia/Qatar',
  work_days: [0, 1, 2, 3, 4],
  work_start: 540,
  work_end: 1080,
  daily_read_limit: 200,
}

export const MAX_RULES = 20
export const MAX_NAME = 80
export const MAX_WHEN = 500
export const MAX_ACTIONS = 6
export const MAX_PLANS = 10
export const MAX_STEPS = 10
/** Three days, in minutes. */
export const MAX_AFTER = 4320
export const MAX_CONTACTS = 20
