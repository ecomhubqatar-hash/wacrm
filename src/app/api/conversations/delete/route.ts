import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** Upper bound per request, so one click can't lock the table for long. */
export const MAX_DELETE_CONVERSATIONS = 500

/**
 * POST /api/conversations/delete
 *
 * Body: { ids: string[] }
 *
 * Deletes whole chats (admins and owners only). Their messages,
 * reactions and notifications go with them (ON DELETE CASCADE); the
 * contact stays in Contacts, and a deal linked to the chat keeps
 * existing but loses the link. Only the CRM's copy is removed: the
 * customer's WhatsApp is untouched.
 *
 * Ids outside the caller's account are ignored, not reported, so the
 * response never confirms that another account's chat exists.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const body = (await request.json().catch(() => null)) as { ids?: unknown } | null
    const ids = Array.isArray(body?.ids)
      ? Array.from(new Set(body.ids.filter((v): v is string => typeof v === 'string' && v.length > 0)))
      : []
    if (ids.length === 0) {
      return NextResponse.json({ error: t('conversations.idsRequired') }, { status: 400 })
    }
    if (ids.length > MAX_DELETE_CONVERSATIONS) {
      return NextResponse.json(
        { error: t('conversations.tooMany', { max: MAX_DELETE_CONVERSATIONS }) },
        { status: 400 },
      )
    }

    const { data: owned, error: lookupError } = await supabase
      .from('conversations')
      .select('id')
      .eq('account_id', accountId)
      .in('id', ids)
    if (lookupError) {
      return NextResponse.json({ error: t('conversations.deleteFailed') }, { status: 500 })
    }
    const ownedIds = (owned ?? []).map((r: { id: string }) => r.id)
    if (ownedIds.length === 0) {
      return NextResponse.json({ deleted: [] })
    }

    // deals.conversation_id has no ON DELETE rule, so a linked deal
    // would block the delete. Keep the deal, drop the link.
    const { error: dealsError } = await supabase
      .from('deals')
      .update({ conversation_id: null })
      .eq('account_id', accountId)
      .in('conversation_id', ownedIds)
    if (dealsError) {
      return NextResponse.json({ error: t('conversations.deleteFailed') }, { status: 500 })
    }

    const { error: deleteError } = await supabase
      .from('conversations')
      .delete()
      .eq('account_id', accountId)
      .in('id', ownedIds)
    if (deleteError) {
      return NextResponse.json({ error: t('conversations.deleteFailed') }, { status: 500 })
    }

    return NextResponse.json({ deleted: ownedIds })
  } catch (err) {
    return toErrorResponse(err)
  }
}
