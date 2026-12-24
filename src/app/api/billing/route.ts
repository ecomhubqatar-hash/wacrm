import { NextResponse } from 'next/server'

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { hasMinRole } from '@/lib/auth/roles'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { needsTerms, type TermsStatus } from '@/lib/platform/terms'
import { DEFAULT_PLAN, numberLimit, type NumberPlan } from '@/lib/platform/number-limit'
import {
  AI_PACK_COLUMNS,
  SETTINGS_COLUMNS,
  creditMonth,
  hasPackOrTrial,
  allowsAi,
  periodAmount,
  planState,
  type AiAddon,
  type AiAgent,
  type AiCredits,
  type AiPack,
  type BillingPeriod,
  type CreditBalance,
  type PlanAccess,
  type PlanState,
  type PlatformSettings,
} from '@/lib/platform/plan'

const t = getT('Api')

export interface BillingInfo extends NumberPlan {
  /** False before migration 066 has been run: show no billing at all. */
  enabled: boolean
  state: PlanState
  paid_until: string | null
  trial_ends_at: string | null
  billing_period: BillingPeriod
  /** How they asked to pay, until they pay. */
  requested_period: BillingPeriod | null
  requested_extra_numbers: number
  /** Null in the platform owner's own workspace, where nothing is counted. */
  agent_credits: AiCredits | null
  agent_topup_requested: number | null
  ai_addon: AiAddon
  ai_requested: boolean
  ai_requested_pack_id: string | null
  ai_topup_requested: boolean
  ai_pack_id: string | null
  /** AI rules and alerts may be used now: a pack or trial credits, and open. */
  has_ai: boolean
  /** The packs on offer. */
  ai_packs: AiPack[]
  /** Null while the AI pack is locked, and in the platform owner's own workspace. */
  pack_credits: AiCredits | null
  number_limit: number
  numbers_used: number
  yearly_amount: number | null
  monthly_amount: number | null
  settings: PlatformSettings
  can_manage: boolean
  /** Ask them to accept the terms before anything else. */
  needs_terms: boolean
  /** The version they accepted last. */
  terms_version: string | null
}

/** GET: the caller's own plan. Works while the workspace is locked. */
export async function GET() {
  try {
    const { accountId, role } = await getCurrentAccount({ allowLocked: true })
    // Service role, scoped by accountId: a locked workspace can't read
    // its own numbers, and prices aren't readable from the browser.
    const db = supabaseAdmin()
    const [plan, settings, numbers, packs, usage] = await Promise.all([
      db
        .from('account_plans')
        .select(
          'status, paid_until, trial_ends_at, billing_period, requested_period, requested_extra_numbers, ai_agent, agent_extra_credits, agent_topup_requested, ai_addon, ai_requested, ai_requested_pack_id, ai_topup_requested, ai_pack_id, ai_extra_credits, included_numbers, paid_extra_numbers, free_extra_numbers, terms_required, terms_version',
        )
        .eq('account_id', accountId)
        .maybeSingle(),
      db.from('platform_settings').select(SETTINGS_COLUMNS).maybeSingle(),
      db
        .from('whatsapp_config')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId),
      db.from('ai_packs').select(AI_PACK_COLUMNS).order('yearly_price', { ascending: true }),
      db
        .from('ai_credit_usage')
        .select('balance, used')
        .eq('account_id', accountId)
        .eq('month', creditMonth()),
    ])
    if (plan.error || settings.error || !settings.data) {
      // 42P01/42703/PGRST*: the migration hasn't been run on this install.
      if (!/^(42P01|42703|PGRST20)/.test((plan.error ?? settings.error)?.code ?? '')) {
        console.error('[billing] load failed:', plan.error ?? settings.error)
        return NextResponse.json({ error: t('billing.loadFailed') }, { status: 500 })
      }
      return NextResponse.json({ enabled: false })
    }

    const row = plan.data as
      | (NumberPlan &
          PlanAccess &
          TermsStatus & {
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
          })
      | null
    const numberPlan = row ?? DEFAULT_PLAN
    const state = planState(row)
    const aiPacks = (packs.data ?? []) as AiPack[]
    const aiAddon = row?.ai_addon ?? 'off'
    const prices = settings.data as unknown as PlatformSettings
    const used = (balance: CreditBalance): number =>
      usage.data?.find((u) => u.balance === balance)?.used ?? 0
    const aiPack = aiPacks.find((p) => p.id === row?.ai_pack_id)
    let packMonthly: number | undefined
    if (aiAddon === 'trial') packMonthly = 0
    else if (aiAddon !== 'off') packMonthly = aiPack?.monthly_credits
    const billed = {
      paid_extra_numbers: numberPlan.paid_extra_numbers,
      ai_addon: aiAddon,
      ai_pack_id: row?.ai_pack_id ?? null,
    }
    const canManage = hasMinRole(role, 'admin')
    const info: BillingInfo = {
      enabled: true,
      state,
      paid_until: row?.paid_until ?? null,
      trial_ends_at: row?.trial_ends_at ?? null,
      billing_period: row?.billing_period ?? 'yearly',
      requested_period: row?.requested_period ?? null,
      requested_extra_numbers: row?.requested_extra_numbers ?? 0,
      agent_credits:
        row?.ai_agent === 'included'
          ? {
              monthly: prices.ai_included_credits,
              used: used('agent'),
              extra: row.agent_extra_credits,
            }
          : null,
      agent_topup_requested: row?.agent_topup_requested ?? null,
      ai_addon: aiAddon,
      ai_requested: row?.ai_requested ?? false,
      ai_requested_pack_id: row?.ai_requested_pack_id ?? null,
      ai_topup_requested: row?.ai_topup_requested ?? false,
      ai_pack_id: row?.ai_pack_id ?? null,
      has_ai: !!row && hasPackOrTrial(row) && allowsAi(state),
      ai_packs: aiPacks,
      pack_credits:
        packMonthly !== undefined
          ? { monthly: packMonthly, used: used('pack'), extra: row?.ai_extra_credits ?? 0 }
          : null,
      included_numbers: numberPlan.included_numbers,
      paid_extra_numbers: numberPlan.paid_extra_numbers,
      free_extra_numbers: numberPlan.free_extra_numbers,
      number_limit: numberLimit(numberPlan),
      numbers_used: numbers.count ?? 0,
      yearly_amount: periodAmount('yearly', prices, aiPacks, billed),
      monthly_amount: periodAmount('monthly', prices, aiPacks, billed),
      settings: prices,
      can_manage: canManage,
      needs_terms: needsTerms(row, canManage),
      terms_version: row?.terms_version ?? null,
    }
    return NextResponse.json(info)
  } catch (error) {
    return toErrorResponse(error)
  }
}
