import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { buildConversationContext } from '@/lib/ai/context'
import { logAiUsage } from '@/lib/ai/usage'
import { readChat } from '@/lib/ai-rules/ask'
import { aiErrorResponse, aiForSetup, askForSetup, bad } from '@/lib/ai-rules/server'
import { MAX_NAME, MAX_WHEN } from '@/lib/ai-rules/types'
import { isUuid } from '@/lib/api/v1/pagination'
import { requireAi, toErrorResponse } from '@/lib/auth/account'

export const maxDuration = 60

/** Would this rule apply to that chat? Changes nothing in the chat. */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireAi('admin')
    const body = await request.json().catch(() => null)
    const when_text = typeof body?.when_text === 'string' ? body.when_text.trim() : ''
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const conversationId = typeof body?.conversation_id === 'string' ? body.conversation_id : ''
    if (!when_text || when_text.length > MAX_WHEN || name.length > MAX_NAME) return bad('invalidRule')
    if (!isUuid(conversationId)) return bad('chatNotFound', 404)

    // Through the caller's own access, so only chats they can open.
    const { data: chat, error } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) throw error
    if (!chat) return bad('chatNotFound', 404)
    const messages = await buildConversationContext(supabase, conversationId)
    if (!messages.some((m) => m.role === 'user')) return bad('chatEmpty')

    const config = await aiForSetup(accountId)
    if (config instanceof NextResponse) return config
    const { matches, summary, usage } = await askForSetup(
      config,
      readChat(config, [{ name, when_text }], messages),
    )
    await logAiUsage(supabaseAdmin(), {
      accountId,
      conversationId,
      mode: 'rule_setup',
      provider: config.provider,
      model: config.model,
      usage,
    })
    return NextResponse.json({
      matched: matches.length > 0,
      reason: matches[0]?.reason ?? null,
      summary,
    })
  } catch (err) {
    return aiErrorResponse(err) ?? toErrorResponse(err)
  }
}
