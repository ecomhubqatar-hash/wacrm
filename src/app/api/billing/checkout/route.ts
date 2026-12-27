import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { siteUrl } from '@/lib/ai-rules/alert'
import { getT } from '@/lib/i18n/translate'
import { getPlatformAdminId } from '@/lib/platform/admin'
import { cardPayment, type CardPaymentPlan } from '@/lib/platform/card-payment'
import {
  AI_PACK_COLUMNS,
  BILLING_PERIODS,
  SETTINGS_COLUMNS,
  periodAmount,
  type AiAddon,
  type AiPack,
  type PlatformSettings,
} from '@/lib/platform/plan'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { createPayment, parsePhone, skipCashConfig } from '@/lib/skipcash/client'

const t = getT('Api')

/**
 * POST { period, phone } — start paying the plan by card. The amount is
 * worked out here, never taken from the browser. Returns SkipCash's page.
 */
export async function POST(request: Request) {
  try {
    // They pay when the workspace is closed, so that must not stop them.
    const { supabase, accountId, userId, account } = await requireRole('admin', {
      allowLocked: true,
    })
    const limit = checkRateLimit(`checkout:${accountId}`, { limit: 5, windowMs: 60_000 })
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as {
      period?: unknown
      phone?: unknown
    } | null
    const period = BILLING_PERIODS.find((p) => p === body?.period)
    if (!period) {
      return NextResponse.json({ error: t('platform.invalidPlan') }, { status: 400 })
    }
    const phone = parsePhone(body?.phone)
    if (!phone) return NextResponse.json({ error: t('billing.invalidPhone') }, { status: 400 })

    const config = skipCashConfig()
    const db = supabaseAdmin()
    const [{ data: auth }, profile, plan, settings, packs, adminId] = await Promise.all([
      supabase.auth.getUser(),
      db.from('profiles').select('full_name').eq('user_id', userId).maybeSingle(),
      db
        .from('account_plans')
        .select(
          'status, paid_until, trial_ends_at, billing_period, paid_extra_numbers, ai_addon, ai_pack_id, terms_required, terms_version',
        )
        .eq('account_id', accountId)
        .maybeSingle(),
      db.from('platform_settings').select(SETTINGS_COLUMNS).maybeSingle(),
      db.from('ai_packs').select(AI_PACK_COLUMNS),
      getPlatformAdminId(),
    ])
    const row = plan.data as
      | (CardPaymentPlan & {
          paid_extra_numbers: number
          ai_addon: AiAddon
          ai_pack_id: string | null
        })
      | null
    const prices = settings.data as unknown as PlatformSettings | null
    const amount =
      row && prices && !packs.error
        ? periodAmount(period, prices, (packs.data ?? []) as AiPack[], row)
        : null
    const site = siteUrl()
    const email = auth.user?.email
    if (
      !config ||
      !prices ||
      !amount ||
      !site ||
      !email ||
      !cardPayment(config.mode, row, prices.currency, !!adminId)
    ) {
      return NextResponse.json({ error: t('billing.cardUnavailable') }, { status: 409 })
    }

    const created = await db
      .from('online_payments')
      .insert({
        account_id: accountId,
        created_by: userId,
        amount,
        months: period === 'monthly' ? 1 : 12,
        test: config.mode === 'test',
      })
      .select('id')
      .single()
    if (created.error) throw new Error(`online_payments: ${created.error.message}`)
    const id = created.data.id as string

    const { gatewayId, payUrl } = await createPayment(config, {
      id,
      amount,
      name: (profile.data?.full_name as string | null) || account.name,
      email,
      phone,
      returnUrl: `${site}/api/billing/checkout/return`,
      webhookUrl: `${site}/api/billing/webhook`,
    })
    // Without this link we couldn't recognise the payment, so don't let them pay.
    const linked = await db.from('online_payments').update({ gateway_id: gatewayId }).eq('id', id)
    if (linked.error) throw new Error(`online_payments: ${linked.error.message}`)
    return NextResponse.json({ url: payUrl })
  } catch (error) {
    if (error instanceof Error && error.constructor === Error) {
      console.error('[billing/checkout] failed:', error)
      return NextResponse.json({ error: t('billing.cardFailed') }, { status: 502 })
    }
    return toErrorResponse(error)
  }
}
