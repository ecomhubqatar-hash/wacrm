import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { requirePlatformAdmin } from '@/lib/platform/admin'
import {
  creditMonth,
  type AiAddon,
  type AiAgent,
  type BillingPeriod,
  type CreditBalance,
  type PlanAccess,
} from '@/lib/platform/plan'
import { DEFAULT_PLAN, numberLimit, type NumberPlan } from '@/lib/platform/number-limit'

const t = getT('Api')

export interface PlatformClient extends NumberPlan, PlanAccess {
  /** True for the workspace of the person asking: it can't be locked. */
  is_own: boolean
  billing_period: BillingPeriod
  /** How they asked to pay, until they pay. */
  requested_period: BillingPeriod | null
  requested_extra_numbers: number
  ai_agent: AiAgent
  /** Extra AI agent credits left. */
  agent_extra_credits: number
  /** How many they asked for. */
  agent_topup_requested: number | null
  /** AI agent credits used this month. */
  agent_used: number
  ai_addon: AiAddon
  ai_requested: boolean
  /** The pack they asked for, if they picked one. */
  ai_requested_pack_id: string | null
  ai_topup_requested: boolean
  ai_pack_id: string | null
  /** Extra AI pack credits left. On a trial, all there are. */
  ai_extra_credits: number
  /** AI pack credits used this month. */
  pack_used: number
  id: string
  name: string
  owner_email: string | null
  created_at: string
  members: number
  numbers_used: number
  number_limit: number
  terms_required: boolean
  /** The version they accepted last, when, and who did. */
  terms_version: string | null
  terms_accepted_at: string | null
  terms_accepted_by: string | null
}

type PlanRow = NumberPlan &
  PlanAccess & {
    billing_period: BillingPeriod
    requested_period: BillingPeriod | null
    requested_extra_numbers: number
    ai_agent: AiAgent
    agent_extra_credits: number
    agent_topup_requested: number | null
    ai_addon: AiAddon
    ai_requested: boolean
    ai_requested_pack_id: string | null
    ai_topup_requested: boolean
    ai_pack_id: string | null
    ai_extra_credits: number
    terms_required: boolean
    terms_version: string | null
    terms_accepted_at: string | null
    terms_accepted_by: string | null
  }

const NO_PLAN: PlanRow = {
  ...DEFAULT_PLAN,
  status: 'active',
  paid_until: null,
  trial_ends_at: null,
  billing_period: 'yearly',
  requested_period: null,
  requested_extra_numbers: 0,
  ai_agent: 'included',
  agent_extra_credits: 0,
  agent_topup_requested: null,
  ai_addon: 'off',
  ai_requested: false,
  ai_requested_pack_id: null,
  ai_topup_requested: false,
  ai_pack_id: null,
  ai_extra_credits: 0,
  terms_required: false,
  terms_version: null,
  terms_accepted_at: null,
  terms_accepted_by: null,
}

const PAGE = 1000

/** PostgREST returns at most 1000 rows a request, so read in pages. */
async function readAll<T>(
  table: string,
  columns: string,
  orderBy: string,
  match: Record<string, string> = {},
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin()
      .from(table)
      .select(columns)
      .match(match)
      .order(orderBy, { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...((data ?? []) as T[]))
    if ((data ?? []).length < PAGE) return rows
  }
}

/** GET: every client workspace with its number usage and limit. */
export async function GET() {
  try {
    const adminId = await requirePlatformAdmin()

    try {
      const [accounts, profiles, numbers, plans, credits] = await Promise.all([
        readAll<{ id: string; name: string; owner_user_id: string; created_at: string }>(
          'accounts', 'id, name, owner_user_id, created_at', 'id',
        ),
        readAll<{ user_id: string; account_id: string | null; email: string | null }>(
          'profiles', 'user_id, account_id, email', 'user_id',
        ),
        readAll<{ account_id: string }>('whatsapp_config', 'account_id', 'id'),
        readAll<PlanRow & { account_id: string }>(
          'account_plans',
          'account_id, included_numbers, paid_extra_numbers, free_extra_numbers, status, paid_until, trial_ends_at, billing_period, requested_period, requested_extra_numbers, ai_agent, agent_extra_credits, agent_topup_requested, ai_addon, ai_requested, ai_requested_pack_id, ai_topup_requested, ai_pack_id, ai_extra_credits, terms_required, terms_version, terms_accepted_at, terms_accepted_by',
          'account_id',
        ),
        readAll<{ account_id: string; balance: CreditBalance; used: number }>(
          'ai_credit_usage', 'account_id, balance, used', 'account_id', { month: creditMonth() },
        ),
      ])

      const ownAccountId = profiles.find((p) => p.user_id === adminId)?.account_id
      const emails = new Map(profiles.map((p) => [p.user_id, p.email]))
      const creditsUsed = new Map(credits.map((c) => [`${c.account_id} ${c.balance}`, c.used]))
      const planOf = new Map(plans.map((p) => [p.account_id, p]))
      const tally = (rows: { account_id: string | null }[]) => {
        const counts = new Map<string, number>()
        for (const { account_id } of rows) {
          if (account_id) counts.set(account_id, (counts.get(account_id) ?? 0) + 1)
        }
        return counts
      }
      const members = tally(profiles)
      const used = tally(numbers)

      const clients: PlatformClient[] = accounts
        .map((a) => {
          const plan = planOf.get(a.id) ?? NO_PLAN
          return {
            id: a.id,
            name: a.name,
            owner_email: emails.get(a.owner_user_id) ?? null,
            created_at: a.created_at,
            members: members.get(a.id) ?? 0,
            numbers_used: used.get(a.id) ?? 0,
            number_limit: numberLimit(plan),
            is_own: a.id === ownAccountId,
            included_numbers: plan.included_numbers,
            paid_extra_numbers: plan.paid_extra_numbers,
            free_extra_numbers: plan.free_extra_numbers,
            status: plan.status,
            paid_until: plan.paid_until,
            trial_ends_at: plan.trial_ends_at,
            billing_period: plan.billing_period,
            requested_period: plan.requested_period,
            requested_extra_numbers: plan.requested_extra_numbers,
            ai_agent: plan.ai_agent,
            agent_extra_credits: plan.agent_extra_credits,
            agent_topup_requested: plan.agent_topup_requested,
            agent_used: creditsUsed.get(`${a.id} agent`) ?? 0,
            ai_addon: plan.ai_addon,
            ai_requested: plan.ai_requested,
            ai_requested_pack_id: plan.ai_requested_pack_id,
            ai_topup_requested: plan.ai_topup_requested,
            ai_pack_id: plan.ai_pack_id,
            ai_extra_credits: plan.ai_extra_credits,
            terms_required: plan.terms_required,
            terms_version: plan.terms_version,
            terms_accepted_at: plan.terms_accepted_at,
            terms_accepted_by: plan.terms_accepted_by,
            pack_used: creditsUsed.get(`${a.id} pack`) ?? 0,
          }
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at))

      return NextResponse.json({ clients })
    } catch (err) {
      console.error('[platform/clients] load failed:', err)
      return NextResponse.json({ error: t('platform.loadFailed') }, { status: 500 })
    }
  } catch (error) {
    return toErrorResponse(error)
  }
}
