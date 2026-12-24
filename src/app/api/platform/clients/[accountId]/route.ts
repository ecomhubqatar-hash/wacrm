import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { requirePlatformAdmin } from '@/lib/platform/admin'
import { numberLimit, parseExtraNumbers, type NumberPlan } from '@/lib/platform/number-limit'

const t = getT('Api')

/**
 * PATCH { paid_extra_numbers?, free_extra_numbers? }
 *
 * Changes how many extra WhatsApp numbers a client may connect. Lowering
 * it never disconnects a number, it only blocks adding more.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ accountId: string }> },
) {
  try {
    const adminId = await requirePlatformAdmin()
    const { accountId } = await context.params

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const changes: Partial<NumberPlan> = {}
    for (const field of ['paid_extra_numbers', 'free_extra_numbers'] as const) {
      if (body?.[field] === undefined) continue
      const value = parseExtraNumbers(body[field])
      if (value === null) {
        return NextResponse.json({ error: t('platform.invalidNumber'), field }, { status: 400 })
      }
      changes[field] = value
    }
    if (Object.keys(changes).length === 0) {
      return NextResponse.json({ error: t('platform.invalidNumber') }, { status: 400 })
    }

    // Only the given columns are written; on a first save the rest take
    // their database defaults.
    const { data, error } = await supabaseAdmin()
      .from('account_plans')
      .upsert(
        { account_id: accountId, ...changes, updated_by: adminId },
        { onConflict: 'account_id' },
      )
      .select('included_numbers, paid_extra_numbers, free_extra_numbers')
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
