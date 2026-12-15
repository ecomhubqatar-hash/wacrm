import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * DELETE /api/messages/:id
 *
 * Removes one message from the CRM. Admins and owners only. This only
 * deletes the CRM's copy: the WhatsApp Cloud API has no way for a
 * business to delete a message on the customer's phone, so the
 * customer still sees anything that was already delivered.
 *
 * If the removed message was the conversation's latest, the inbox
 * preview is rebuilt from the newest message that remains.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const { supabase, accountId } = await requireRole('admin')

    const { data: message, error: msgError } = await supabase
      .from('messages')
      .select('id, conversation_id')
      .eq('id', id)
      .maybeSingle()
    if (msgError || !message) {
      return NextResponse.json({ error: t('messages.notFound') }, { status: 404 })
    }

    // RLS already scopes messages to the caller's account; this check
    // makes the account boundary explicit rather than implied.
    const { data: conversation } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', message.conversation_id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!conversation) {
      return NextResponse.json({ error: t('messages.notFound') }, { status: 404 })
    }

    const { error: deleteError } = await supabase
      .from('messages')
      .delete()
      .eq('id', id)
    if (deleteError) {
      return NextResponse.json({ error: t('messages.deleteFailed') }, { status: 500 })
    }

    // Keep the conversation-list preview in step with what is left.
    const { data: latest } = await supabase
      .from('messages')
      .select('content_text, created_at')
      .eq('conversation_id', message.conversation_id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    await supabase
      .from('conversations')
      .update({
        last_message_text: latest?.content_text ?? null,
        last_message_at: latest?.created_at ?? null,
      })
      .eq('id', message.conversation_id)

    return NextResponse.json({
      deleted: id,
      conversation_id: message.conversation_id,
      last_message_text: latest?.content_text ?? null,
      last_message_at: latest?.created_at ?? null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
