import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { parseExtraNumbers } from '@/lib/platform/number-limit'

const t = getT('Api')

/**
 * POST { numbers } or { ai } — ask the platform owner for more WhatsApp
 * numbers, or for the AI features. Only records the wish; the plan changes
 * when the owner grants it. 0 or false withdraws the request.
 */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      numbers?: unknown
      ai?: unknown
    } | null
    if (typeof body?.ai === 'boolean') return await save(accountId, { ai_requested: body.ai })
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
  wish: { requested_extra_numbers: number } | { ai_requested: boolean },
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
