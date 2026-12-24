// ============================================================
// Inbound Messenger / Instagram message → contact, conversation and
// message rows, then the same automations and AI auto-reply the
// WhatsApp webhook runs.
//
// Deliberately leaner than the WhatsApp path: Flows (WhatsApp button
// menus) are not run for these channels.
// ============================================================

import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt } from '@/lib/whatsapp/encryption'
import { isUniqueViolation } from '@/lib/contacts/dedupe'
import { reopenClosedConversation } from '@/lib/conversations/reopen'
import { claimFirstInboundMessage } from '@/lib/conversations/first-inbound'
import { mirrorInboundMedia } from '@/lib/whatsapp/mirror-inbound-media'
import { runAutomationsForTrigger } from '@/lib/automations/engine'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'
import { watchInbound } from '@/lib/ai-rules/watch'
import { isWorkspaceOpen } from '@/lib/platform/plan'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'

import { getSocialProfile } from './meta-social-api'
import {
  contentTypeForAttachment,
  previewForInbound,
  type InboundSocialMessage,
} from './webhook-parse'
import type { SocialPlatform } from './types'

export interface SocialChannelRow {
  id: string
  account_id: string
  user_id: string
  platform: SocialPlatform
  external_id: string
  page_id: string
  access_token: string
}

const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'file'])

function idColumn(platform: SocialPlatform): 'fb_psid' | 'ig_user_id' {
  return platform === 'messenger' ? 'fb_psid' : 'ig_user_id'
}

export async function findSocialChannel(
  db: SupabaseClient,
  platform: SocialPlatform,
  externalId: string,
): Promise<SocialChannelRow | null> {
  const { data, error } = await db
    .from('social_channels')
    .select('id, account_id, user_id, platform, external_id, page_id, access_token')
    .eq('platform', platform)
    .eq('external_id', externalId)
    .maybeSingle()
  if (error) {
    console.error('[social] channel lookup failed:', error.message)
    return null
  }
  return (data as SocialChannelRow | null) ?? null
}

async function findOrCreateContact(
  db: SupabaseClient,
  channel: SocialChannelRow,
  senderId: string,
  pageToken: string,
): Promise<{ id: string; wasCreated: boolean } | null> {
  const col = idColumn(channel.platform)
  const lookup = async () => {
    const { data } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', channel.account_id)
      .eq(col, senderId)
      .maybeSingle()
    return (data as { id: string } | null) ?? null
  }

  const existing = await lookup()
  if (existing) return { id: existing.id, wasCreated: false }

  const profile = await getSocialProfile(channel.platform, senderId, pageToken)
  const fallbackName =
    channel.platform === 'messenger' ? 'Facebook user' : 'Instagram user'

  const { data: created, error } = await db
    .from('contacts')
    .insert({
      account_id: channel.account_id,
      user_id: channel.user_id,
      // No phone number on these channels; '' is the same convention as
      // BSUID-only WhatsApp contacts (migration 040).
      phone: '',
      name: profile.name || fallbackName,
      avatar_url: profile.avatarUrl,
      [col]: senderId,
      ...(channel.platform === 'instagram' && profile.username
        ? { ig_username: profile.username }
        : {}),
    })
    .select('id')
    .single()

  if (error || !created) {
    if (isUniqueViolation(error)) {
      const raced = await lookup()
      if (raced) return { id: raced.id, wasCreated: false }
    }
    console.error('[social] contact create failed:', error?.message)
    return null
  }
  return { id: (created as { id: string }).id, wasCreated: true }
}

interface ConversationRow {
  id: string
  status?: string | null
  first_inbound_at?: string | null
  social_channel_id?: string | null
}

async function findOrCreateConversation(
  db: SupabaseClient,
  channel: SocialChannelRow,
  contactId: string,
): Promise<{ conversation: ConversationRow; created: boolean } | null> {
  const lookup = async () => {
    const { data } = await db
      .from('conversations')
      .select('id, status, first_inbound_at, social_channel_id')
      .eq('account_id', channel.account_id)
      .eq('contact_id', contactId)
      .order('created_at', { ascending: true })
      .limit(1)
    return ((data as ConversationRow[] | null) ?? [])[0] ?? null
  }

  const existing = await lookup()
  if (existing) {
    if (existing.social_channel_id !== channel.id) {
      await db
        .from('conversations')
        .update({ social_channel_id: channel.id, channel: channel.platform })
        .eq('id', existing.id)
    }
    return { conversation: existing, created: false }
  }

  const { data: created, error } = await db
    .from('conversations')
    .insert({
      account_id: channel.account_id,
      user_id: channel.user_id,
      contact_id: contactId,
      status: 'open',
      channel: channel.platform,
      social_channel_id: channel.id,
    })
    .select('id, status, first_inbound_at, social_channel_id')
    .single()

  if (error || !created) {
    if (isUniqueViolation(error)) {
      const raced = await lookup()
      if (raced) return { conversation: raced, created: false }
    }
    console.error('[social] conversation create failed:', error?.message)
    return null
  }
  return { conversation: created as ConversationRow, created: true }
}

/**
 * Copy a Meta CDN attachment into our own storage (those links expire).
 * Falls back to the original link when the copy fails.
 */
async function storeAttachment(
  db: SupabaseClient,
  accountId: string,
  m: InboundSocialMessage,
  index: number,
  url: string,
  pageToken: string,
): Promise<string> {
  try {
    const mirrored = await mirrorInboundMedia({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      storage: db.storage as any,
      accountId,
      mediaId: `${m.platform}-${m.mid.replace(/[^A-Za-z0-9_-]/g, '').slice(-60)}-${index}`,
      downloadUrl: url,
      accessToken: pageToken,
      messageTimestamp: Math.floor(m.timestamp / 1000),
    })
    return mirrored ?? url
  } catch (err) {
    console.warn('[social] media copy failed, keeping Meta link:', err)
    return url
  }
}

/** Handle one inbound customer message. Never throws. */
export async function processSocialInbound(
  db: SupabaseClient,
  m: InboundSocialMessage,
): Promise<void> {
  try {
    const channel = await findSocialChannel(db, m.platform, m.channelExternalId)
    if (!channel) {
      console.warn(
        `[social] no connected ${m.platform} channel for ${m.channelExternalId}; ignoring`,
      )
      return
    }
    const pageToken = decrypt(channel.access_token)

    const contact = await findOrCreateContact(db, channel, m.senderId, pageToken)
    if (!contact) return
    const conv = await findOrCreateConversation(db, channel, contact.id)
    if (!conv) return
    const conversation = conv.conversation

    if (conv.created) {
      await dispatchWebhookEvent(db, channel.account_id, 'conversation.created', {
        conversation_id: conversation.id,
        contact_id: contact.id,
      })
    }

    // One row per message. An attachment-only message with several
    // files keeps the first as the media and lists the rest as links.
    const receivedAt = new Date(m.timestamp).toISOString()
    const first = m.attachments[0]
    let contentType: string = 'text'
    let mediaUrl: string | null = null
    let contentText: string | null = m.text
    if (first?.url && MEDIA_TYPES.has(first.type)) {
      contentType = contentTypeForAttachment(first.type)
      mediaUrl = await storeAttachment(db, channel.account_id, m, 0, first.url, pageToken)
    } else if (first?.url) {
      // Shared post, reel, story mention…: keep it as a link.
      contentText = [m.text, `Shared ${first.type.replace(/_/g, ' ')}: ${first.url}`]
        .filter(Boolean)
        .join('\n')
    }
    const extra = m.attachments.slice(1).filter((a) => a.url)
    if (extra.length > 0) {
      contentText = [contentText, ...extra.map((a) => a.url as string)]
        .filter(Boolean)
        .join('\n')
    }

    let replyToInternalId: string | null = null
    if (m.replyToMid) {
      const { data: parent } = await db
        .from('messages')
        .select('id')
        .eq('conversation_id', conversation.id)
        .eq('message_id', m.replyToMid)
        .maybeSingle()
      replyToInternalId = (parent as { id: string } | null)?.id ?? null
    }

    // Idempotent on (conversation_id, message_id): Meta retries deliveries.
    const { data: inserted, error: msgError } = await db
      .from('messages')
      .upsert(
        {
          conversation_id: conversation.id,
          sender_type: 'customer',
          content_type: contentType,
          content_text: contentText,
          media_url: mediaUrl,
          message_id: m.mid,
          status: 'delivered',
          created_at: receivedAt,
          reply_to_message_id: replyToInternalId,
        },
        { onConflict: 'conversation_id,message_id', ignoreDuplicates: true },
      )
      .select('id')

    if (msgError) {
      console.error('[social] message insert failed:', msgError.message)
      return
    }
    if (!inserted || inserted.length === 0) return // replayed delivery

    const isFirstInbound = await claimFirstInboundMessage(db, conversation, receivedAt)

    const { error: bumpErr } = await db.rpc('bump_conversation_on_inbound', {
      p_conversation_id: conversation.id,
      p_last_message_text: previewForInbound(m),
    })
    if (bumpErr) console.error('[social] conversation bump failed:', bumpErr.message)

    await reopenClosedConversation(db, conversation)

    // A locked client's messages are kept (above), but nothing answers.
    if (!(await isWorkspaceOpen(db, channel.account_id))) return

    const inboundText = m.text ?? ''
    const triggers: (
      | 'new_contact_created'
      | 'first_inbound_message'
      | 'new_message_received'
      | 'keyword_match'
    )[] = ['new_message_received', 'keyword_match']
    if (contact.wasCreated) triggers.unshift('new_contact_created')
    if (isFirstInbound) triggers.unshift('first_inbound_message')
    for (const triggerType of triggers) {
      await runAutomationsForTrigger({
        accountId: channel.account_id,
        triggerType,
        contactId: contact.id,
        context: { message_text: inboundText, conversation_id: conversation.id },
      }).catch((err) => console.error('[social] automation dispatch failed:', err))
    }

    if (inboundText.trim()) {
      await dispatchInboundToAiReply({
        accountId: channel.account_id,
        conversationId: conversation.id,
        contactId: contact.id,
        configOwnerUserId: channel.user_id,
        inboundMessageId: m.mid,
      })
    }

    // Same as the WhatsApp webhook: waits a few seconds, so it runs apart.
    after(() =>
      watchInbound({
        accountId: channel.account_id,
        conversationId: conversation.id,
        contactId: contact.id,
        messageId: m.mid,
      }),
    )

    await dispatchWebhookEvent(db, channel.account_id, 'message.received', {
      conversation_id: conversation.id,
      contact_id: contact.id,
      whatsapp_message_id: m.mid,
      content_type: contentType,
      text: contentText,
      channel: m.platform,
    })
  } catch (err) {
    console.error('[social] inbound processing failed:', err)
  }
}
