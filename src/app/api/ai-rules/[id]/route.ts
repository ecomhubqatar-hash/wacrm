import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { bad, loadTargets, targetIds } from '@/lib/ai-rules/server'
import { RULE_STATUSES, type RuleStatus } from '@/lib/ai-rules/types'
import { parseDraft } from '@/lib/ai-rules/validate'
import { isUuid } from '@/lib/api/v1/pagination'
import { requireAi, toErrorResponse } from '@/lib/auth/account'

type Params = { params: Promise<{ id: string }> }

/** Body: { status } to switch a rule, or the whole edited rule. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const { accountId } = await requireAi('admin')
    const { id } = await params
    if (!isUuid(id)) return bad('ruleNotFound', 404)
    const db = supabaseAdmin()
    const body = await request.json().catch(() => null)

    let values: Record<string, unknown>
    if (body && typeof body === 'object' && 'status' in body) {
      if (!RULE_STATUSES.includes(body.status as RuleStatus)) return bad('invalidRule')
      values = { status: body.status }
    } else {
      const draft = parseDraft(body, targetIds(await loadTargets(db, accountId)))
      if (!draft) return bad('invalidRule')
      values = { ...draft }
    }

    const { data, error } = await db
      .from('ai_rules')
      .update({ ...values, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('account_id', accountId)
      .select('id, name, when_text, actions, status')
      .maybeSingle()
    if (error) throw error
    return data ? NextResponse.json({ rule: data }) : bad('ruleNotFound', 404)
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { accountId } = await requireAi('admin')
    const { id } = await params
    if (!isUuid(id)) return bad('ruleNotFound', 404)
    const { error } = await supabaseAdmin()
      .from('ai_rules')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) throw error
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
