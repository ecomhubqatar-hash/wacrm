/**
 * Pure helpers for the coexistence webhooks: numbers connected from the
 * WhatsApp Business app keep working in the phone app, so Meta also
 * sends us
 *   - `smb_message_echoes`: messages the business sent from the phone app
 *   - `history`: up to six months of past chats, in chunks
 *   - `smb_app_state_sync`: the phone app's contacts
 * The webhook route does the database work; these functions only shape
 * Meta's payloads so they can be tested on their own.
 */

import { normalizePhone } from './phone-utils'

export const COEXISTENCE_FIELDS = new Set(['smb_message_echoes', 'history', 'smb_app_state_sync'])

export function isCoexistenceField(field: string | undefined): boolean {
  return !!field && COEXISTENCE_FIELDS.has(field)
}

/** Message types the messages.content_type CHECK constraint accepts. */
const ALLOWED_CONTENT_TYPES = new Set([
  'text', 'image', 'document', 'audio', 'video', 'location', 'template', 'interactive',
])

export interface CoexMessage {
  id: string
  from?: string
  to?: string
  to_user_id?: string
  timestamp: string
  type: string
  text?: { body?: string }
  image?: { caption?: string }
  video?: { caption?: string }
  document?: { caption?: string; filename?: string }
  location?: { name?: string; address?: string; latitude?: number; longitude?: number }
  history_context?: { status?: string }
}

export interface CoexRow {
  contentType: string
  contentText: string
}

/**
 * Text and type to store for a message we can't (or don't) fetch media
 * for. History media arrives as `media_placeholder`; the files are not
 * downloaded, so the chat shows a short label instead.
 */
export function describeCoexMessage(m: CoexMessage): CoexRow {
  switch (m.type) {
    case 'text':
      return { contentType: 'text', contentText: m.text?.body ?? '' }
    case 'image':
    case 'video':
    case 'document': {
      const caption = m[m.type]?.caption
      const filename = m.type === 'document' ? m.document?.filename : undefined
      return {
        contentType: 'text',
        contentText: caption || filename || `[${m.type}]`,
      }
    }
    case 'location': {
      const l = m.location
      const label = [l?.name, l?.address].filter(Boolean).join(', ')
      return { contentType: 'location', contentText: label || '[location]' }
    }
    case 'media_placeholder':
      return { contentType: 'text', contentText: '[media]' }
    default:
      return {
        contentType: ALLOWED_CONTENT_TYPES.has(m.type) ? m.type : 'text',
        contentText: `[${m.type}]`,
      }
  }
}

/** True when `from` is the business's own number (it sent the message). */
export function isFromBusiness(from: string | undefined, businessDisplayPhone: string | undefined): boolean {
  if (!from || !businessDisplayPhone) return false
  return normalizePhone(from) === normalizePhone(businessDisplayPhone)
}

const STATUSES = new Set(['sent', 'delivered', 'read', 'failed'])

/** messages.status for a business message from the history import. */
export function historyStatus(raw: string | undefined): string {
  const s = (raw ?? '').toLowerCase()
  if (s === 'played') return 'read'
  return STATUSES.has(s) ? s : 'sent'
}

/** Types that are not chat messages and must not be stored as one. */
export function isSkippedEchoType(type: string): boolean {
  return type === 'revoke' || type === 'edit' || type === 'reaction'
}

export function metaTimestampToIso(ts: string | number | undefined): string {
  const n = typeof ts === 'number' ? ts : Number.parseInt(String(ts ?? ''), 10)
  return Number.isFinite(n) ? new Date(n * 1000).toISOString() : new Date().toISOString()
}
