import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// PUT { channel_kind, channel_id, user_ids } — replace who can see a
// channel's chats. An empty list means everyone in the workspace.
export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as {
      channel_kind?: unknown
      channel_id?: unknown
      user_ids?: unknown
    } | null
    const kind = body?.channel_kind
    const channelId = typeof body?.channel_id === 'string' ? body.channel_id : ''
    const userIds = Array.isArray(body?.user_ids)
      ? [...new Set((body!.user_ids as unknown[]).filter((u): u is string => typeof u === 'string'))]
      : null
    if ((kind !== 'whatsapp' && kind !== 'social') || !channelId || !userIds) {
      return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })
    }

    // The channel must belong to this workspace.
    const { data: channel } = await supabase
      .from(kind === 'whatsapp' ? 'whatsapp_config' : 'social_channels')
      .select('id')
      .eq('id', channelId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!channel) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })

    // Only people in this workspace can be listed.
    if (userIds.length) {
      const { data: members } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('account_id', accountId)
        .in('user_id', userIds)
      const known = new Set(((members ?? []) as Array<{ user_id: string }>).map((m) => m.user_id))
      if (userIds.some((u) => !known.has(u))) {
        return NextResponse.json({ error: t('common.notFound') }, { status: 400 })
      }
    }

    const { error: delErr } = await supabase
      .from('channel_members')
      .delete()
      .eq('account_id', accountId)
      .eq('channel_kind', kind)
      .eq('channel_id', channelId)
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })

    if (userIds.length) {
      const { error: insErr } = await supabase.from('channel_members').insert(
        userIds.map((user_id) => ({
          account_id: accountId,
          channel_kind: kind,
          channel_id: channelId,
          user_id,
        })),
      )
      if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 })
    }
    return NextResponse.json({ ok: true, user_ids: userIds })
  } catch (err) {
    return toErrorResponse(err)
  }
}
