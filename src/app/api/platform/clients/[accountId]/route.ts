import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { requirePlatformAdmin } from '@/lib/platform/admin'
import type { PlanAccess } from '@/lib/platform/plan'
import { numberLimit, parseExtraNumbers, type NumberPlan } from '@/lib/platform/number-limit'

const t = getT('Api')

function isDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value
  )
}

/**
 * PATCH { paid_extra_numbers?, free_extra_numbers?, status?, paid_until? }
 *
 * Changes how many extra WhatsApp numbers a client may connect, and
 * whether the client is open. Lowering the numbers never disconnects one,
 * it only blocks adding more. `paid_until: null` means no end date.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ accountId: string }> },
) {
  try {
    const adminId = await requirePlatformAdmin()
    const { accountId } = await context.params

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const changes: Partial<NumberPlan & PlanAccess> & { requested_extra_numbers?: number } = {}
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
    if (Object.keys(changes).length === 0) {
      return NextResponse.json({ error: t('platform.invalidNumber') }, { status: 400 })
    }

    // Locking yourself out would leave nobody able to undo it here.
    if (changes.status === 'locked' || changes.paid_until) {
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
        'included_numbers, paid_extra_numbers, free_extra_numbers, status, paid_until, requested_extra_numbers',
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

    const plan = data as NumberPlan
    return NextResponse.json({ ...plan, number_limit: numberLimit(plan) })
  } catch (error) {
    return toErrorResponse(error)
  }
}
