import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { parseExtraNumbers } from '@/lib/platform/number-limit'
import type { AgentTopup } from '@/lib/platform/plan'

const t = getT('Api')

/**
 * POST { numbers }, { agent_topup }, { ai, pack_id? } or { ai_topup } — ask
 * the platform owner for more WhatsApp numbers, extra AI agent credits (one
 * of the sizes on offer), an AI pack, or extra credits for it. Only records the wish; the plan changes
 * when the owner grants it. 0 or false withdraws the request.
 */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      numbers?: unknown
      agent_topup?: unknown
      ai?: unknown
      pack_id?: unknown
      ai_topup?: unknown
    } | null
    if (typeof body?.agent_topup === 'number') {
      const credits = body.agent_topup
      if (credits === 0) return await save(accountId, { agent_topup_requested: null })
      const { data } = await supabaseAdmin()
        .from('platform_settings')
        .select('agent_topups')
        .maybeSingle()
      const offers = (data?.agent_topups ?? []) as AgentTopup[]
      if (!offers.some((o) => o.credits === credits)) {
        return NextResponse.json({ error: t('platform.invalidCredits') }, { status: 400 })
      }
      return await save(accountId, { agent_topup_requested: credits })
    }
    if (typeof body?.ai === 'boolean') {
      const packId = body.ai && typeof body.pack_id === 'string' ? body.pack_id : null
      return await save(accountId, { ai_requested: body.ai, ai_requested_pack_id: packId })
    }
    if (typeof body?.ai_topup === 'boolean') {
      return await save(accountId, { ai_topup_requested: body.ai_topup })
    }
    const numbers = parseExtraNumbers(body?.numbers)
    if (numbers === null) {
      return NextResponse.json({ error: t('platform.invalidNumber') }, { status: 400 })
    }
    return await save(accountId, { requested_extra_numbers: numbers })
  } catch (error) {
    return toErrorResponse(error)
  }
}

async function save(
  accountId: string,
  wish:
    | { requested_extra_numbers: number }
    | { agent_topup_requested: number | null }
    | { ai_requested: boolean; ai_requested_pack_id: string | null }
    | { ai_topup_requested: boolean },
) {
  const { error } = await supabaseAdmin()
    .from('account_plans')
    .update(wish)
    .eq('account_id', accountId)
  if (error) {
    console.error('[billing] request failed:', error)
    return NextResponse.json({ error: t('platform.saveFailed') }, { status: 500 })
  }
  return NextResponse.json(wish)
}
