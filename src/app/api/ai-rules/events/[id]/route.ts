import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { applyActions } from '@/lib/ai-rules/apply'
import { bad, requireAi } from '@/lib/ai-rules/server'
import { loadTeam } from '@/lib/ai-rules/team'
import type { AiRuleEvent, RuleEventStatus } from '@/lib/ai-rules/types'
import { isUuid } from '@/lib/api/v1/pagination'
import { toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'

type Params = { params: Promise<{ id: string }> }

/** Body: { decision: 'apply' | 'dismiss' } on a suggestion. */
export async function POST(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireAi('agent')
    const { id } = await params
    const decision = (await request.json().catch(() => null))?.decision
    if (decision !== 'apply' && decision !== 'dismiss') return bad('invalidDecision')
    if (!isUuid(id)) return bad('suggestionNotFound', 404)

    // Through the caller's own access: they must be able to see the chat.
    const { data, error } = await supabase
      .from('ai_rule_events')
      .select('id, conversation_id, contact_id, rule_name, actions, reason, summary, contact:contacts(name, phone)')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) throw error
    if (!data) return bad('suggestionNotFound', 404)
    const event = data as unknown as AiRuleEvent & {
      contact: { name: string | null; phone: string | null } | null
    }

    // Only one click wins when two people decide at the same time.
    const admin = supabaseAdmin()
    let status: RuleEventStatus = decision === 'apply' ? 'done' : 'dismissed'
    const { data: claimed, error: claimError } = await admin
      .from('ai_rule_events')
      .update({ status, decided_by: userId, decided_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'suggested')
      .select('id')
    if (claimError) throw claimError
    if (!claimed?.length) return bad('alreadyDecided', 409)

    if (decision === 'apply') {
      const t = getT('AiRules.event')
      const name = event.contact?.name?.trim() || event.contact?.phone || t('someone')
      const ok = await applyActions(
        admin,
        {
          accountId,
          conversationId: event.conversation_id,
          contactId: event.contact_id,
          title: t('title', { rule: event.rule_name, name }),
          body: [event.reason, event.summary].filter(Boolean).join('\n'),
          actions: event.actions,
        },
        await loadTeam(admin, accountId),
      )
      if (!ok) {
        status = 'failed'
        await admin.from('ai_rule_events').update({ status }).eq('id', id)
      }
    }
    return NextResponse.json({ status })
  } catch (err) {
    return toErrorResponse(err)
  }
}
