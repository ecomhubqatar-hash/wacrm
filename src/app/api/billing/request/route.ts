import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { parseExtraNumbers } from '@/lib/platform/number-limit'

const t = getT('Api')

/**
 * POST { numbers } — ask the platform owner for more WhatsApp numbers.
 * Only records the wish; the limit changes when the owner grants it.
 * 0 withdraws the request.
 */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as { numbers?: unknown } | null
    const numbers = parseExtraNumbers(body?.numbers)
    if (numbers === null) {
      return NextResponse.json({ error: t('platform.invalidNumber') }, { status: 400 })
    }
    const { error } = await supabaseAdmin()
      .from('account_plans')
      .update({ requested_extra_numbers: numbers })
      .eq('account_id', accountId)
    if (error) {
      console.error('[billing] request failed:', error)
      return NextResponse.json({ error: t('platform.saveFailed') }, { status: 500 })
    }
    return NextResponse.json({ requested_extra_numbers: numbers })
  } catch (error) {
    return toErrorResponse(error)
  }
}
