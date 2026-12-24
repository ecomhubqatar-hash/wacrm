import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { bad, loadTargets, requireAi, targetIds } from '@/lib/ai-rules/server'
import { parseSettings } from '@/lib/ai-rules/validate'
import { toErrorResponse } from '@/lib/auth/account'

export async function PUT(request: Request) {
  try {
    const { accountId } = await requireAi('admin')
    const db = supabaseAdmin()
    const { memberIds } = targetIds(await loadTargets(db, accountId))
    const settings = parseSettings(await request.json().catch(() => null), memberIds)
    if (!settings) return bad('invalidSettings')

    const { data: before, error: readError } = await db
      .from('alert_settings')
      .select('no_reply_on, no_reply_since')
      .eq('account_id', accountId)
      .maybeSingle()
    if (readError) throw readError

    const now = new Date().toISOString()
    const { error } = await db.from('alert_settings').upsert({
      ...settings,
      account_id: accountId,
      // Counting starts when alerts are switched on, so old unanswered
      // chats don't all send an email at once.
      no_reply_since: settings.no_reply_on && !before?.no_reply_on ? now : (before?.no_reply_since ?? null),
      updated_at: now,
    })
    if (error) throw error
    return NextResponse.json({ settings })
  } catch (err) {
    return toErrorResponse(err)
  }
}
