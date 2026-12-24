import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { logAiUsage } from '@/lib/ai/usage'
import { draftRule } from '@/lib/ai-rules/ask'
import { aiErrorResponse, aiForSetup, askForSetup, bad, loadTargets } from '@/lib/ai-rules/server'
import { requireAi, toErrorResponse } from '@/lib/auth/account'

export const maxDuration = 60

/** Turns { text } into a rule for the person to check. Saves nothing. */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireAi('admin')
    const body = await request.json().catch(() => null)
    const text = typeof body?.text === 'string' ? body.text.trim() : ''
    if (!text || text.length > 1000) return bad('describeRule')

    const db = supabaseAdmin()
    const targets = await loadTargets(db, accountId)
    const config = await aiForSetup(accountId)
    if (config instanceof NextResponse) return config
    const { draft, usage } = await askForSetup(config, draftRule(config, text, targets))
    await logAiUsage(db, {
      accountId,
      conversationId: null,
      mode: 'rule_setup',
      provider: config.provider,
      model: config.model,
      usage,
    })
    return NextResponse.json({ draft })
  } catch (err) {
    return aiErrorResponse(err) ?? toErrorResponse(err)
  }
}
