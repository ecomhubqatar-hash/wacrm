// ============================================================
// Outbound on Messenger / Instagram conversations.
//
// The WhatsApp send core (`sendMessageToConversation`) and the
// automation sender hand a conversation over here when its `channel`
// is not WhatsApp. Text and media (image / video / audio / document)
// are supported; WhatsApp templates and interactive messages are not.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt } from '@/lib/whatsapp/encryption'
import { supabaseAdmin } from '@/lib/flows/admin-client'

import { sendSocialMessage, type SocialAttachmentKind } from './meta-social-api'
import type { SocialPlatform } from './types'

export class SocialSendError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'SocialSendError'
    this.code = code
    this.status = status
  }
}

const PLATFORM_LABEL: Record<SocialPlatform, string> = {
  messenger: 'Messenger',
  instagram: 'Instagram',
}

interface ConversationLike {
  id: string
  channel: SocialPlatform
  social_channel_id?: string | null
  contact?: {
    id: string
    fb_psid?: string | null
    ig_user_id?: string | null
  } | null
}

async function loadTarget(
  db: SupabaseClient,
  accountId: string,
  conversation: ConversationLike,
) {
  const platform = conversation.channel
  const recipientId =
    platform === 'messenger'
      ? conversation.contact?.fb_psid
      : conversation.contact?.ig_user_id
  if (!recipientId) {
    throw new SocialSendError(
      'bad_request',
      `This contact has no ${PLATFORM_LABEL[platform]} id to reply to.`,
      400,
    )
  }

  let query = db
    .from('social_channels')
    .select('id, page_id, access_token, platform')
    .eq('account_id', accountId)
    .eq('platform', platform)
  if (conversation.social_channel_id) {
    query = query.eq('id', conversation.social_channel_id)
  }
  const { data } = await query.order('created_at', { ascending: true }).limit(1)
  const row = (data as { id: string; page_id: string; access_token: string }[] | null)?.[0]
  if (!row) {
    throw new SocialSendError(
      'channel_not_configured',
      `${PLATFORM_LABEL[platform]} is not connected. Connect it in Settings → Facebook & Instagram.`,
      400,
    )
  }
  return { platform, recipientId, pageId: row.page_id, pageAccessToken: decrypt(row.access_token) }
}

function explainMetaFailure(platform: SocialPlatform, message: string): string {
  // The 24-hour rule is by far the most common failure; say it plainly.
  if (/outside of allowed window|24 hour|window/i.test(message)) {
    return `${PLATFORM_LABEL[platform]} only allows replies within 24 hours of the customer's last message.`
  }
  return `${PLATFORM_LABEL[platform]} error: ${message}`
}

export interface SocialOutbound {
  messageType: string
  contentText?: string | null
  mediaUrl?: string | null
}

/** Send through Meta and return the message id. Throws SocialSendError. */
export async function sendOnSocialChannel(
  db: SupabaseClient,
  accountId: string,
  conversation: ConversationLike,
  out: SocialOutbound,
): Promise<string> {
  const { messageType, contentText, mediaUrl } = out
  const target = await loadTarget(db, accountId, conversation)
  const label = PLATFORM_LABEL[target.platform]

  if (messageType === 'template' || messageType === 'interactive') {
    throw new SocialSendError(
      'bad_request',
      `${label} does not support WhatsApp ${messageType} messages. Send a normal message instead.`,
      400,
    )
  }

  const kindFor: Record<string, SocialAttachmentKind> = {
    image: 'image',
    video: 'video',
    audio: 'audio',
    document: 'file',
  }

  try {
    if (messageType === 'text') {
      return await sendSocialMessage({ ...target, text: contentText ?? '' })
    }
    const kind = kindFor[messageType]
    if (!kind || !mediaUrl) {
      throw new SocialSendError('bad_request', `Unsupported message type for ${label}.`, 400)
    }
    const mid = await sendSocialMessage({ ...target, attachment: { kind, url: mediaUrl } })
    // Messenger / Instagram attachments carry no caption: send it as a
    // follow-up text so it is not lost.
    if (contentText?.trim() && messageType !== 'audio') {
      await sendSocialMessage({ ...target, text: contentText })
    }
    return mid
  } catch (err) {
    if (err instanceof SocialSendError) throw err
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[social] ${label} send failed:`, message)
    throw new SocialSendError('meta_error', explainMetaFailure(target.platform, message), 502)
  }
}

/**
 * Full agent send on a social conversation: send, store the message,
 * update the conversation preview. Mirrors what the WhatsApp core does.
 */
export async function sendAndRecordSocialMessage(
  db: SupabaseClient,
  accountId: string,
  conversation: ConversationLike,
  params: SocialOutbound & { senderId?: string | null; replyToMessageId?: string | null },
): Promise<{ messageId: string; whatsappMessageId: string }> {
  const mid = await sendOnSocialChannel(db, accountId, conversation, params)

  const { data: row, error } = await db
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      sender_type: 'agent',
      sender_id: params.senderId ?? null,
      content_type: params.messageType,
      content_text: params.contentText ?? null,
      media_url: params.mediaUrl || null,
      message_id: mid,
      status: 'sent',
      reply_to_message_id: params.replyToMessageId || null,
    })
    .select('id')
    .single()
  if (error || !row) {
    throw new SocialSendError(
      'db_error',
      `Message sent but failed to save: ${error?.message ?? 'unknown error'}`,
      500,
    )
  }

  const now = new Date().toISOString()
  await db
    .from('conversations')
    .update({
      last_message_text: params.contentText || `[${params.messageType}]`,
      last_message_at: now,
      updated_at: now,
    })
    .eq('id', conversation.id)

  // A human replying pauses any automation-driven Flow run, like WhatsApp.
  try {
    if (conversation.contact?.id) {
      await supabaseAdmin()
        .from('flow_runs')
        .update({ status: 'paused_by_agent', ended_at: now, end_reason: 'agent_replied' })
        .eq('account_id', accountId)
        .eq('contact_id', conversation.contact.id)
        .eq('status', 'active')
    }
  } catch {
    // best-effort
  }

  return { messageId: (row as { id: string }).id, whatsappMessageId: mid }
}

/**
 * For the automation / AI sender: if the conversation is a Messenger or
 * Instagram one, send `text` there, store it as a bot message and return
 * the message id. Returns null for WhatsApp conversations so the caller
 * carries on with its own path.
 */
export async function engineSendSocialTextIfSocial(args: {
  accountId: string
  conversationId: string
  text: string
}): Promise<string | null> {
  const db = supabaseAdmin()
  const { data: conv } = await db
    .from('conversations')
    .select('id, channel, social_channel_id, contact:contacts(id, fb_psid, ig_user_id)')
    .eq('id', args.conversationId)
    .eq('account_id', args.accountId)
    .maybeSingle()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c = conv as any
  if (!c || (c.channel !== 'messenger' && c.channel !== 'instagram')) return null

  const mid = await sendOnSocialChannel(db, args.accountId, c, {
    messageType: 'text',
    contentText: args.text,
  })
  const { error } = await db.from('messages').insert({
    conversation_id: args.conversationId,
    sender_type: 'bot',
    content_type: 'text',
    content_text: args.text,
    message_id: mid,
    status: 'sent',
  })
  if (error) throw new Error(`Message sent but failed to save: ${error.message}`)
  const now = new Date().toISOString()
  await db
    .from('conversations')
    .update({ last_message_text: args.text, last_message_at: now, updated_at: now })
    .eq('id', args.conversationId)
    .eq('account_id', args.accountId)
  return mid
}
