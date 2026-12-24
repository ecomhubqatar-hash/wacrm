import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { isContactUsed, sendConfirmation } from '@/lib/ai-rules/contacts'
import { bad, CONTACT_COLUMNS } from '@/lib/ai-rules/server'
import type { AiRule, AlertContact, AlertPlan } from '@/lib/ai-rules/types'
import { isUuid } from '@/lib/api/v1/pagination'
import { requireAi, toErrorResponse } from '@/lib/auth/account'

type Params = { params: Promise<{ id: string }> }

async function find(accountId: string, id: string) {
  if (!isUuid(id)) return null
  const { data, error } = await supabaseAdmin()
    .from('alert_contacts')
    .select(`${CONTACT_COLUMNS}, token`)
    .eq('id', id)
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) throw error
  return data as (AlertContact & { token: string }) | null
}

/** Sends the confirmation email again. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const { accountId } = await requireAi('admin')
    const contact = await find(accountId, (await params).id)
    if (!contact) return bad('contactNotFound', 404)
    // Someone who stopped the emails has to come back by themselves.
    if (contact.status !== 'pending') return bad('contactDecided', 409)
    const result = await sendConfirmation(supabaseAdmin(), accountId, contact)
    if (result !== 'sent') return bad(`confirmation.${result}`, result === 'limit' ? 429 : 502)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const { accountId } = await requireAi('admin')
    const contact = await find(accountId, (await params).id)
    if (!contact) return NextResponse.json({ ok: true })
    // Kept, so that adding the address again can't undo their choice.
    if (contact.status === 'stopped') return bad('contactStopped', 409)

    const db = supabaseAdmin()
    const [rules, settings] = await Promise.all([
      db.from('ai_rules').select('actions').eq('account_id', accountId),
      db.from('alert_settings').select('plans').eq('account_id', accountId).maybeSingle(),
    ])
    const readError = rules.error ?? settings.error
    if (readError) throw readError
    const plans = (settings.data?.plans ?? []) as AlertPlan[]
    if (isContactUsed(contact.id, rules.data as Pick<AiRule, 'actions'>[], plans)) {
      return bad('contactUsed', 409)
    }

    const { error } = await db.from('alert_contacts').delete().eq('id', contact.id)
    if (error) throw error
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
