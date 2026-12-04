// ============================================================
// Pure parsing of Meta's Page (Messenger) and Instagram webhooks
// into a flat list of inbound customer messages. Kept free of I/O so
// it can be unit tested against Meta's documented payloads.
// ============================================================

import type { SocialPlatform } from './types'

export interface InboundAttachment {
  /** Meta's attachment type: image, video, audio, file, … */
  type: string
  url: string | null
}

export interface InboundSocialMessage {
  platform: SocialPlatform
  /** Page id (messenger) or Instagram account id (instagram): `entry[].id`. */
  channelExternalId: string
  /** The customer's PSID / IGSID. */
  senderId: string
  /** Meta's message id. For a postback (button tap) one is synthesised. */
  mid: string
  /** Epoch milliseconds. */
  timestamp: number
  text: string | null
  attachments: InboundAttachment[]
  replyToMid: string | null
  /** A tap on a button / quick reply / ice-breaker, when present. */
  postbackPayload: string | null
}

interface RawMessaging {
  sender?: { id?: string }
  recipient?: { id?: string }
  timestamp?: number
  message?: {
    mid?: string
    text?: string
    is_echo?: boolean
    is_deleted?: boolean
    is_unsupported?: boolean
    attachments?: { type?: string; payload?: { url?: string } }[]
    reply_to?: { mid?: string }
    quick_reply?: { payload?: string }
  }
  postback?: { mid?: string; title?: string; payload?: string }
}

export interface RawSocialWebhook {
  object?: string
  entry?: { id?: string; time?: number; messaging?: RawMessaging[] }[]
}

export function platformForObject(object: string | undefined): SocialPlatform | null {
  if (object === 'page') return 'messenger'
  if (object === 'instagram') return 'instagram'
  return null
}

/**
 * Extract the customer messages from a webhook body. Echoes (our own
 * sends coming back), deletions, reads and deliveries are dropped.
 */
export function parseSocialWebhook(body: RawSocialWebhook): InboundSocialMessage[] {
  const platform = platformForObject(body?.object)
  if (!platform) return []
  const out: InboundSocialMessage[] = []

  for (const entry of body.entry ?? []) {
    const channelExternalId = entry?.id
    if (!channelExternalId) continue

    for (const m of entry.messaging ?? []) {
      const senderId = m?.sender?.id
      if (!senderId) continue
      // A message the Page / account itself sent (from our CRM or from
      // Meta Business Suite) comes back as an echo, with the business as
      // sender. Never treat that as a customer message.
      if (senderId === channelExternalId) continue
      const timestamp = typeof m.timestamp === 'number' ? m.timestamp : Date.now()

      if (m.message) {
        const msg = m.message
        if (msg.is_echo || msg.is_deleted || !msg.mid) continue
        out.push({
          platform,
          channelExternalId,
          senderId,
          mid: msg.mid,
          timestamp,
          text: msg.text ?? null,
          attachments: (msg.attachments ?? []).map((a) => ({
            type: a?.type ?? 'file',
            url: a?.payload?.url ?? null,
          })),
          replyToMid: msg.reply_to?.mid ?? null,
          postbackPayload: msg.quick_reply?.payload ?? null,
        })
        continue
      }

      if (m.postback) {
        const pb = m.postback
        out.push({
          platform,
          channelExternalId,
          senderId,
          mid: pb.mid || `postback:${senderId}:${timestamp}`,
          timestamp,
          text: pb.title ?? pb.payload ?? null,
          attachments: [],
          replyToMid: null,
          postbackPayload: pb.payload ?? null,
        })
      }
    }
  }
  return out
}

/** messages.content_type for an inbound attachment type. */
export function contentTypeForAttachment(type: string): 'image' | 'video' | 'audio' | 'document' {
  if (type === 'image' || type === 'video' || type === 'audio') return type
  return 'document'
}

/** Preview text for the conversation list. */
export function previewForInbound(m: InboundSocialMessage): string {
  if (m.text?.trim()) return m.text
  const first = m.attachments[0]
  if (!first) return '[message]'
  return `[${contentTypeForAttachment(first.type)}]`
}
