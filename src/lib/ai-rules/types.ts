// Rules the AI checks new messages against, and no-reply alerts.
// Tables: migration 071.

/** Who an action is for: the workspace's manager or owner, or a member's user id. */
export type RulePerson = 'manager' | 'owner' | (string & {})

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

export interface AlertSettings {
  manager_id: string | null
  no_reply_on: boolean
  no_reply_minutes: number
  manager_after_minutes: number | null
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
  'manager_id, no_reply_on, no_reply_minutes, manager_after_minutes, hours_only, timezone, work_days, work_start, work_end, daily_read_limit'

/** Same values as the column defaults in migration 071. */
export const DEFAULT_SETTINGS: AlertSettings = {
  manager_id: null,
  no_reply_on: false,
  no_reply_minutes: 15,
  manager_after_minutes: 10,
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
