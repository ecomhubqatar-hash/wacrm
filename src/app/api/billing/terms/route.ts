import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { TERMS_VERSION } from '@/lib/platform/terms'

const t = getT('Api')

/** POST { version }: an admin accepts the terms for their workspace. */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin', { allowLocked: true })
    const body = (await request.json().catch(() => null)) as { version?: unknown } | null
    // A tab left open since before a change shows an older text.
    if (body?.version !== TERMS_VERSION) {
      return NextResponse.json({ error: t('billing.termsChanged') }, { status: 409 })
    }
    const { error } = await supabaseAdmin().rpc('accept_terms', {
      p_account_id: accountId,
      p_user_id: userId,
      p_version: TERMS_VERSION,
    })
    if (error) {
      console.error('[billing/terms] accept failed:', error)
      return NextResponse.json({ error: t('billing.termsFailed') }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    return toErrorResponse(error)
  }
}
