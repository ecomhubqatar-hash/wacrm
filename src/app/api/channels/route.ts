import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import { checkSocialChannel, getWhatsAppNumberDetails } from '@/lib/channels/meta-channel'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

// Settings → Manage channels.
//   GET  every WhatsApp number + Facebook Page + Instagram account in one
//        list, with live status from Meta and who can see each one's chats.
// Tokens never leave the server.

export interface ChannelRow {
  id: string
  kind: 'whatsapp' | 'social'
  type: 'whatsapp' | 'messenger' | 'instagram'
  name: string
  /** Phone number, @username or Page id. */
  handle: string
  is_default: boolean
  status: 'active' | 'disconnected'
  status_detail: string | null
  quality_rating: string | null
  messaging_limit: string | null
  name_status: string | null
  phone_number_id: string | null
  waba_id: string | null
  created_at: string | null
  member_ids: string[]
}

function safeDecrypt(value: string | null): string | null {
  if (!value) return null
  try {
    return decrypt(value)
  } catch {
    return null
  }
}

export async function GET() {
  try {
    const { supabase, accountId, userId, role } = await requireRole('viewer')
    const limit = checkRateLimit(`channels:${userId}`, RATE_LIMITS.whatsappHealth)
    if (!limit.success) return rateLimitResponse(limit)

    const [wa, social, access] = await Promise.all([
      supabase
        .from('whatsapp_config')
        .select('id, label, phone_number_id, waba_id, access_token, is_default, created_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: true }),
      supabase
        .from('social_channels')
        .select('id, platform, external_id, page_id, name, username, access_token, created_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: true }),
      supabase
        .from('channel_members')
        .select('channel_kind, channel_id, user_id')
        .eq('account_id', accountId),
    ])

    const membersOf = (kind: string, id: string) =>
      ((access.data ?? []) as Array<{ channel_kind: string; channel_id: string; user_id: string }>)
        .filter((m) => m.channel_kind === kind && m.channel_id === id)
        .map((m) => m.user_id)

    const waRows = (wa.data ?? []) as Array<{
      id: string
      label: string | null
      phone_number_id: string
      waba_id: string | null
      access_token: string
      is_default: boolean
      created_at: string | null
    }>
    const socialRows = (social.error ? [] : (social.data ?? [])) as Array<{
      id: string
      platform: 'messenger' | 'instagram'
      external_id: string
      page_id: string
      name: string | null
      username: string | null
      access_token: string
      created_at: string | null
    }>

    const channels: ChannelRow[] = await Promise.all([
      ...waRows.map(async (row): Promise<ChannelRow> => {
        const token = safeDecrypt(row.access_token)
        const live = token
          ? await getWhatsAppNumberDetails(row.phone_number_id, token)
          : { details: null, error: 'token_unreadable' }
        const d = live.details
        return {
          id: row.id,
          kind: 'whatsapp',
          type: 'whatsapp',
          name: row.label || d?.verified_name || 'WhatsApp',
          handle: d?.display_phone_number || row.phone_number_id,
          is_default: row.is_default,
          status: d ? 'active' : 'disconnected',
          status_detail: live.error,
          quality_rating: d?.quality_rating ?? null,
          messaging_limit: d?.messaging_limit ?? null,
          name_status: d?.name_status ?? null,
          phone_number_id: row.phone_number_id,
          waba_id: row.waba_id,
          created_at: row.created_at,
          member_ids: membersOf('whatsapp', row.id),
        }
      }),
      ...socialRows.map(async (row): Promise<ChannelRow> => {
        const token = safeDecrypt(row.access_token)
        const error = token ? await checkSocialChannel(row.external_id, token) : 'token_unreadable'
        return {
          id: row.id,
          kind: 'social',
          type: row.platform,
          name: row.name || (row.platform === 'instagram' ? 'Instagram' : 'Facebook'),
          handle: row.platform === 'instagram' && row.username ? `@${row.username}` : row.page_id,
          is_default: false,
          status: error ? 'disconnected' : 'active',
          status_detail: error,
          quality_rating: null,
          messaging_limit: null,
          name_status: null,
          phone_number_id: null,
          waba_id: null,
          created_at: row.created_at,
          member_ids: membersOf('social', row.id),
        }
      }),
    ])

    return NextResponse.json({
      channels,
      canManage: role === 'owner' || role === 'admin',
      // channel_members missing = migration 064 not run yet.
      needsMigration: !!access.error,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
