import { NextResponse } from 'next/server'

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { hasMinRole } from '@/lib/auth/roles'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { DEFAULT_PLAN, numberLimit, type NumberPlan } from '@/lib/platform/number-limit'
import {
  AI_PACK_COLUMNS,
  SETTINGS_COLUMNS,
  creditMonth,
  isOpen,
  yearlyAmount,
  planState,
  type AiAddon,
  type AiCredits,
  type AiPack,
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
  requested_extra_numbers: number
  ai_addon: AiAddon
  ai_requested: boolean
  ai_requested_pack_id: string | null
  ai_topup_requested: boolean
  ai_pack_id: string | null
  /** AI features may be used now: unlocked, and the workspace is open. */
  has_ai: boolean
  /** The packs on offer. */
  ai_packs: AiPack[]
  /** Null while AI is locked, or runs on the client's own key. */
  ai_credits: AiCredits | null
  number_limit: number
  numbers_used: number
  yearly_amount: number | null
  settings: PlatformSettings
  can_manage: boolean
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
          'status, paid_until, requested_extra_numbers, ai_addon, ai_requested, ai_requested_pack_id, ai_topup_requested, ai_pack_id, ai_extra_credits, included_numbers, paid_extra_numbers, free_extra_numbers',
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
        .select('used')
        .eq('account_id', accountId)
        .eq('month', creditMonth())
        .maybeSingle(),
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
          PlanAccess & {
            requested_extra_numbers: number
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
    const aiPack = aiPacks.find((p) => p.id === row?.ai_pack_id)
    const aiAddon = row?.ai_addon ?? 'off'
    const prices = settings.data as unknown as PlatformSettings
    const info: BillingInfo = {
      enabled: true,
      state,
      paid_until: row?.paid_until ?? null,
      requested_extra_numbers: row?.requested_extra_numbers ?? 0,
      ai_addon: aiAddon,
      ai_requested: row?.ai_requested ?? false,
      ai_requested_pack_id: row?.ai_requested_pack_id ?? null,
      ai_topup_requested: row?.ai_topup_requested ?? false,
      ai_pack_id: row?.ai_pack_id ?? null,
      has_ai: aiAddon !== 'off' && isOpen(state),
      ai_packs: aiPacks,
      ai_credits:
        aiAddon !== 'off' && aiPack
          ? {
              monthly: aiPack.monthly_credits,
              used: usage.data?.used ?? 0,
              extra: row?.ai_extra_credits ?? 0,
            }
          : null,
      included_numbers: numberPlan.included_numbers,
      paid_extra_numbers: numberPlan.paid_extra_numbers,
      free_extra_numbers: numberPlan.free_extra_numbers,
      number_limit: numberLimit(numberPlan),
      numbers_used: numbers.count ?? 0,
      yearly_amount: yearlyAmount(prices, aiPacks, {
        paid_extra_numbers: numberPlan.paid_extra_numbers,
        ai_addon: aiAddon,
        ai_pack_id: row?.ai_pack_id ?? null,
      }),
      settings: prices,
      can_manage: hasMinRole(role, 'admin'),
    }
    return NextResponse.json(info)
  } catch (error) {
    return toErrorResponse(error)
  }
}
