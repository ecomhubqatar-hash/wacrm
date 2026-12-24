import type { SupabaseClient } from '@supabase/supabase-js'

/** Days a client keeps working after paid_until. Same value in migration 066. */
export const GRACE_DAYS = 7

/** How clients pay. Same values as in migration 075. */
export const BILLING_PERIODS = ['monthly', 'yearly'] as const
export type BillingPeriod = (typeof BILLING_PERIODS)[number]

/** Show "payment due soon" this many days before paid_until. */
export const DUE_SOON_DAYS: Record<BillingPeriod, number> = { monthly: 7, yearly: 30 }

export type PlanStatus = 'trial' | 'pending' | 'active' | 'locked'

/**
 * What the client experiences:
 *   trial        looking around for free, without AI
 *   trial_ended  the free trial is over, nothing paid yet (closed)
 *   pending      signed up, waiting for the first payment (closed)
 *   active       paid, or open with no end date
 *   late         paid_until has passed, still open for the grace days
 *   locked       closed, by hand or because the grace days ran out
 */
export type PlanState = 'trial' | 'trial_ended' | 'pending' | 'active' | 'late' | 'locked'

export interface PlanAccess {
  status: PlanStatus
  /** YYYY-MM-DD, or null for no end date. */
  paid_until: string | null
  /** When the free trial ends, as a timestamp. Null without one. */
  trial_ends_at: string | null
}

const DAY_MS = 86_400_000

/** Whole days from today (UTC, like the database) to a YYYY-MM-DD date. */
export function daysUntil(date: string, now: Date = new Date()): number {
  const today = Date.parse(now.toISOString().slice(0, 10))
  return Math.round((Date.parse(date) - today) / DAY_MS)
}

/** Days left of a free trial, counting a started day as a whole one. */
export function trialDaysLeft(endsAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((Date.parse(endsAt) - now.getTime()) / DAY_MS))
}

/** A YYYY-MM-DD date moved by whole days. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10)
}

/** A YYYY-MM-DD date for people, the same day in every time zone. */
export function formatDay(date: string, locale: string): string {
  return new Date(date).toLocaleDateString(locale, { dateStyle: 'medium', timeZone: 'UTC' })
}

export function planState(plan: PlanAccess | null | undefined, now: Date = new Date()): PlanState {
  if (!plan) return 'active'
  if (plan.status === 'trial') {
    const open = !!plan.trial_ends_at && Date.parse(plan.trial_ends_at) > now.getTime()
    return open ? 'trial' : 'trial_ended'
  }
  if (plan.status !== 'active') return plan.status
  if (!plan.paid_until) return 'active'
  const days = daysUntil(plan.paid_until, now)
  if (days >= 0) return 'active'
  return days >= -GRACE_DAYS ? 'late' : 'locked'
}

export function isOpen(state: PlanState): boolean {
  return state === 'trial' || state === 'active' || state === 'late'
}

/** AI comes with a paid plan, not with the free trial. */
export function allowsAi(state: PlanState): boolean {
  return isOpen(state) && state !== 'trial'
}

/**
 * Whether bots, automations and API keys may run for a workspace. For
 * service-role code, which row level security doesn't cover.
 *
 * Open when the plan can't be read: a database hiccup must not silence a
 * paying client's bots, and before migration 066 there is no plan to read.
 */
export async function isWorkspaceOpen(db: SupabaseClient, accountId: string): Promise<boolean> {
  try {
    const { data, error } = await db
      .from('account_plans')
      .select('status, paid_until, trial_ends_at')
      .eq('account_id', accountId)
      .maybeSingle()
    return !!error || isOpen(planState(data as PlanAccess | null))
  } catch {
    return true
  }
}

/**
 * The AI agent comes with every plan. 'included' runs on the platform
 * owner's AI key and uses credits. 'own_key' is the platform owner's own
 * workspace, where nothing is counted; clients can't be given it.
 */
export type AiAgent = 'included' | 'own_key'

/**
 * The AI pack (AI rules and alerts). A trial has free credits, given once,
 * and is locked when they are used up.
 */
export const AI_ADDON = ['trial', 'paid', 'free', 'off'] as const
export type AiAddon = (typeof AI_ADDON)[number]

/** The AI agent and the AI pack have separate credits. */
export type CreditBalance = 'agent' | 'pack'

/** An AI pack the platform owner sells. */
export interface AiPack {
  id: string
  name: string
  monthly_credits: number
  yearly_price: number
}

export const AI_PACK_COLUMNS = 'id, name, monthly_credits, yearly_price'

/** One balance of AI credits. Null instead of this when nothing is counted. */
export interface AiCredits {
  /** 0 on a trial, which only has `extra`. */
  monthly: number
  used: number
  /** Extra credits left, used after the monthly ones. */
  extra: number
}

/**
 * What one use takes. An answer: 1 to read the message, 1 to write the
 * reply. Checking a chat against the AI rules: 1.
 */
export const CREDITS_PER_USE: Record<CreditBalance, number> = { agent: 2, pack: 1 }

/** Tell the client once this share of the month's credits is used. */
const LOW_CREDITS_AT = 0.8

export function creditLevel(
  balance: CreditBalance,
  credits: AiCredits,
): 'ok' | 'low' | 'out' {
  const left = Math.max(0, credits.monthly - credits.used) + credits.extra
  if (left < CREDITS_PER_USE[balance]) return 'out'
  return credits.extra === 0 && credits.used >= credits.monthly * LOW_CREDITS_AT ? 'low' : 'ok'
}

/** The month `ai_credit_usage` counts in, like the database: UTC. */
export function creditMonth(now: Date = new Date()): string {
  return `${now.toISOString().slice(0, 7)}-01`
}

/** What decides whether AI rules and alerts are unlocked. */
export interface AiPackPlan {
  ai_addon: AiAddon
  ai_extra_credits: number
}

/** Has the AI pack, or trial credits left. Same as my_workspace_has_ai() in migration 072. */
export function hasPackOrTrial(plan: AiPackPlan): boolean {
  if (plan.ai_addon === 'trial') return plan.ai_extra_credits > 0
  return plan.ai_addon !== 'off'
}

/**
 * `unlocked`: may be used by or run for a workspace, because it is open,
 * past its free trial and, for the pack, has it or is trying it. `managed`: runs on the
 * platform owner's AI key and uses credits.
 *
 * Like isWorkspaceOpen, a failed read counts as unlocked.
 */
export async function loadAiAccess(
  db: SupabaseClient,
  accountId: string,
  balance: CreditBalance,
): Promise<{ unlocked: boolean; managed: boolean }> {
  try {
    const { data, error } = await db
      .from('account_plans')
      .select('status, paid_until, trial_ends_at, ai_agent, ai_addon, ai_pack_id, ai_extra_credits')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) return { unlocked: true, managed: false }
    const plan = data as
      | (PlanAccess & AiPackPlan & { ai_agent: AiAgent; ai_pack_id: string | null })
      | null
    const open = !!plan && allowsAi(planState(plan))
    if (balance === 'agent') return { unlocked: open, managed: plan?.ai_agent === 'included' }
    return {
      unlocked: open && hasPackOrTrial(plan),
      managed: plan?.ai_addon === 'trial' || !!plan?.ai_pack_id,
    }
  } catch {
    return { unlocked: true, managed: false }
  }
}

/** Whether AI rules and alerts may run for a workspace. */
export async function hasAiAddon(db: SupabaseClient, accountId: string): Promise<boolean> {
  return (await loadAiAccess(db, accountId, 'pack')).unlocked
}

/** One-time extra credits for the AI agent, in one of the sizes on offer. */
export interface AgentTopup {
  credits: number
  price: number
}

export interface PlatformSettings {
  currency: string
  yearly_price: number | null
  /** The plan per month when paid monthly. */
  monthly_price: number | null
  /** Free trial of new clients. 0 = none, they wait to be opened. */
  trial_days: number
  extra_number_price: number | null
  /** AI agent credits a month in every plan. */
  ai_included_credits: number
  agent_topups: AgentTopup[]
  /** AI pack credits a new client gets once, to try it. */
  ai_trial_credits: number
  /** One-time extra credits for clients on an AI pack. */
  ai_topup_credits: number | null
  ai_topup_price: number | null
  contact_whatsapp: string | null
  payment_instructions: string | null
}

export const SETTINGS_COLUMNS =
  'currency, yearly_price, monthly_price, trial_days, extra_number_price, ai_included_credits, agent_topups, ai_trial_credits, ai_topup_credits, ai_topup_price, contact_whatsapp, payment_instructions'

/**
 * The bill for one period, or null while the prices it needs aren't set.
 * Paid monthly, the add-ons cost a twelfth of their yearly price.
 */
export function periodAmount(
  period: BillingPeriod,
  settings: Pick<PlatformSettings, 'yearly_price' | 'monthly_price' | 'extra_number_price'>,
  packs: AiPack[],
  plan: { paid_extra_numbers: number; ai_addon: AiAddon; ai_pack_id: string | null },
): number | null {
  const base = period === 'monthly' ? settings.monthly_price : settings.yearly_price
  const numbers =
    plan.paid_extra_numbers === 0 ? 0 : settings.extra_number_price
  const ai =
    plan.ai_addon === 'paid'
      ? (packs.find((p) => p.id === plan.ai_pack_id)?.yearly_price ?? null)
      : 0
  if (base === null || numbers === null || ai === null) return null
  const addons = plan.paid_extra_numbers * numbers + ai
  return base + (period === 'monthly' ? Math.round((addons / 12) * 100) / 100 : addons)
}

/**
 * What add-ons cost until paid_until when bought before it, so that
 * everything renews on one date. Counts a started month as a whole one.
 */
export function addonUntilRenewal(
  yearlyPrice: number,
  paidUntil: string,
  now: Date = new Date(),
): { months: number; amount: number } {
  const end = new Date(paidUntil)
  const months = Math.max(
    0,
    (end.getUTCFullYear() - now.getUTCFullYear()) * 12 +
      end.getUTCMonth() -
      now.getUTCMonth() +
      (end.getUTCDate() > now.getUTCDate() ? 1 : 0),
  )
  return { months, amount: Math.round(((yearlyPrice * months) / 12) * 100) / 100 }
}

export function formatMoney(amount: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount)
}
