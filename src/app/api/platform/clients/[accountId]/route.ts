import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { requirePlatformAdmin } from '@/lib/platform/admin'
import { AI_ADDON, AI_AGENT, type AiAddon, type AiAgent, type PlanAccess } from '@/lib/platform/plan'
import { numberLimit, parseExtraNumbers, type NumberPlan } from '@/lib/platform/number-limit'

const t = getT('Api')

function isDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value
  )
}

function isCreditCount(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000
  )
}

/**
 * PATCH { paid_extra_numbers?, free_extra_numbers?, status?, paid_until?,
 *         ai_agent?, add_agent_credits?,
 *         ai_addon?, ai_pack_id?, add_ai_credits? }
 *
 * Changes how many extra WhatsApp numbers a client may connect, whether
 * the client is open, and what AI they have. Lowering the numbers never
 * disconnects one, it only blocks adding more. `paid_until: null` means no
 * end date. `ai_pack_id: null` means they use their own AI key, so a paid
 * AI pack needs one. `add_agent_credits` and `add_ai_credits` add to the
 * extra credits left, for the AI agent and the AI pack.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ accountId: string }> },
) {
  try {
    const adminId = await requirePlatformAdmin()
    const { accountId } = await context.params

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const changes: Partial<NumberPlan & PlanAccess> & {
      requested_extra_numbers?: number
      ai_agent?: AiAgent
      agent_topup_requested?: null
      ai_addon?: AiAddon
      ai_requested?: boolean
      ai_requested_pack_id?: null
      ai_topup_requested?: boolean
      ai_pack_id?: string | null
    } = {}
    for (const field of ['paid_extra_numbers', 'free_extra_numbers'] as const) {
      if (body?.[field] === undefined) continue
      const value = parseExtraNumbers(body[field])
      if (value === null) {
        return NextResponse.json({ error: t('platform.invalidNumber'), field }, { status: 400 })
      }
      changes[field] = value
      // The client's request is answered once the numbers are set.
      changes.requested_extra_numbers = 0
    }
    if (body?.status !== undefined) {
      if (body.status !== 'active' && body.status !== 'locked') {
        return NextResponse.json({ error: t('platform.invalidPlan') }, { status: 400 })
      }
      changes.status = body.status
    }
    if (body?.paid_until !== undefined) {
      if (body.paid_until !== null && !isDate(body.paid_until)) {
        return NextResponse.json({ error: t('platform.invalidPlan') }, { status: 400 })
      }
      changes.paid_until = body.paid_until as string | null
    }
    if (body?.ai_agent !== undefined) {
      const aiAgent = AI_AGENT.find((a) => a === body.ai_agent)
      if (!aiAgent) {
        return NextResponse.json({ error: t('platform.invalidPlan') }, { status: 400 })
      }
      changes.ai_agent = aiAgent
      changes.agent_topup_requested = null
    }
    if (body?.ai_addon !== undefined) {
      const aiAddon = AI_ADDON.find((a) => a === body.ai_addon)
      if (!aiAddon) {
        return NextResponse.json({ error: t('platform.invalidPlan') }, { status: 400 })
      }
      const packId = body.ai_pack_id ?? null
      if ((packId !== null && typeof packId !== 'string') || (aiAddon === 'paid' && !packId)) {
        return NextResponse.json({ error: t('platform.choosePack') }, { status: 400 })
      }
      changes.ai_addon = aiAddon
      // Saving the AI settings answers whatever they asked for.
      changes.ai_requested = false
      changes.ai_requested_pack_id = null
      changes.ai_topup_requested = false
      // Locking keeps the pack, so unlocking again picks up where it was.
      if (aiAddon !== 'off') changes.ai_pack_id = aiAddon === 'trial' ? null : packId
    }
    const add = { agent: body?.add_agent_credits ?? 0, pack: body?.add_ai_credits ?? 0 }
    if (!isCreditCount(add.agent) || !isCreditCount(add.pack)) {
      return NextResponse.json({ error: t('platform.invalidCredits') }, { status: 400 })
    }
    if (Object.keys(changes).length === 0 && !add.agent && !add.pack) {
      return NextResponse.json({ error: t('platform.invalidNumber') }, { status: 400 })
    }

    // Locking yourself out would leave nobody able to undo it here, and
    // clients' AI runs on the owner's own setup.
    if (changes.status === 'locked' || changes.paid_until || changes.ai_agent || changes.ai_addon) {
      const { data: me } = await supabaseAdmin()
        .from('profiles')
        .select('account_id')
        .eq('user_id', adminId)
        .maybeSingle()
      if (me?.account_id === accountId) {
        return NextResponse.json({ error: t('platform.ownWorkspace') }, { status: 400 })
      }
    }

    // Only the given columns are written; on a first save the rest take
    // their database defaults.
    const { data, error } = await supabaseAdmin()
      .from('account_plans')
      .upsert(
        { account_id: accountId, ...changes, updated_by: adminId },
        { onConflict: 'account_id' },
      )
      .select(
        'included_numbers, paid_extra_numbers, free_extra_numbers, status, paid_until, requested_extra_numbers, ai_agent, agent_extra_credits, agent_topup_requested, ai_addon, ai_requested, ai_requested_pack_id, ai_topup_requested, ai_pack_id, ai_extra_credits',
      )
      .single()
    if (error) {
      // 23503: no such account. 22P02: the id isn't a UUID.
      if (error.code === '23503' || error.code === '22P02') {
        return NextResponse.json({ error: t('platform.clientNotFound') }, { status: 404 })
      }
      console.error('[platform/clients] save failed:', error)
      return NextResponse.json({ error: t('platform.saveFailed') }, { status: 500 })
    }

    const plan = data as unknown as NumberPlan & {
      agent_extra_credits: number
      ai_extra_credits: number
    }
    for (const [balance, column] of [
      ['agent', 'agent_extra_credits'],
      ['pack', 'ai_extra_credits'],
    ] as const) {
      if (!add[balance]) continue
      const { data: left, error: creditError } = await supabaseAdmin().rpc('add_ai_credits', {
        p_account_id: accountId,
        p_credits: add[balance],
        p_balance: balance,
      })
      if (creditError) {
        console.error('[platform/clients] adding credits failed:', creditError)
        return NextResponse.json({ error: t('platform.creditsNotAdded') }, { status: 500 })
      }
      plan[column] = left as number
    }
    return NextResponse.json({ ...plan, number_limit: numberLimit(plan) })
  } catch (error) {
    return toErrorResponse(error)
  }
}
