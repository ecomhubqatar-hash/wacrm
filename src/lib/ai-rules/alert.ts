import type { SupabaseClient } from '@supabase/supabase-js'
import { sendMail, smtpConfig } from '@/lib/email/smtp'
import { getT } from '@/lib/i18n/translate'
import type { Recipient } from './team'

const t = getT('AiRules.email')

export interface AlertItem {
  type: 'no_reply' | 'ai_rule' | 'ai_trial_ended'
  /** Null for ai_trial_ended, which is about the workspace. */
  conversationId: string | null
  contactId: string | null
  title: string
  /** One or more short lines. */
  body: string
}

export function siteUrl(): string | null {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '')
  if (explicit) return explicit
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return vercel ? `https://${vercel}` : null
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Tells one person about one or more chats: in the CRM's notifications,
 * and in a single email. The notification is what counts. An email that
 * can't be sent (no mailbox set up, daily cap reached, provider error) is
 * logged and skipped.
 */
export async function alertPerson(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  items: AlertItem[],
  options: { email: boolean } = { email: true },
): Promise<void> {
  if (items.length === 0) return
  const { error } = await db.from('notifications').insert(
    items.map((item) => ({
      account_id: accountId,
      user_id: userId,
      type: item.type,
      conversation_id: item.conversationId,
      contact_id: item.contactId,
      title: item.title,
      body: item.body,
    })),
  )
  // Someone was already told that the trial ended and hasn't read it yet.
  if (error?.code === '23505') return
  if (error) console.error('[alerts] notification failed:', error.message)
  if (!options.email) return
  try {
    // The login address, not the profile's copy, which its owner can edit.
    const { data } = await db.auth.admin.getUserById(userId)
    if (data.user?.email) await emailAlert(db, accountId, data.user.email, items)
  } catch (err) {
    console.error('[alerts] finding an address failed:', err)
  }
}

/**
 * Tells a member, or an address outside the team. An address has no
 * notifications to fall back on, so if its email can't be sent the manager
 * gets a notification instead.
 */
export async function alertRecipient(
  db: SupabaseClient,
  accountId: string,
  recipient: Recipient,
  managerId: string,
  items: AlertItem[],
): Promise<void> {
  if (recipient.kind === 'member') return alertPerson(db, accountId, recipient.userId, items)
  const { email, token } = recipient.contact
  const site = siteUrl()
  const sent = await emailAlert(db, accountId, email, items, site && contactLink(site, token))
  if (!sent) await alertPerson(db, accountId, managerId, items, { email: false })
}

/** Where someone outside the team agrees to alerts, or stops them. */
export function contactLink(site: string, token: string): string {
  return `${site}/alert-email/${token}`
}

/** One email about one or more chats. False when it couldn't be sent. */
async function emailAlert(
  db: SupabaseClient,
  accountId: string,
  to: string,
  items: AlertItem[],
  stopUrl: string | null = null,
): Promise<boolean> {
  const config = smtpConfig()
  if (!config) return false
  try {
    const { data: allowed, error } = await db.rpc('claim_alert_email', { p_account: accountId })
    if (error) throw new Error(error.message)
    if (allowed !== true) {
      console.warn(`[alerts] daily email cap reached, account ${accountId}`)
      return false
    }

    const site = siteUrl()
    const link = (item: AlertItem) => {
      if (!site) return null
      return item.conversationId
        ? `${site}/inbox?c=${item.conversationId}`
        : `${site}/settings?tab=billing`
    }
    await sendMail(config, {
      to,
      // Names come from customers. A line break must not reach a header.
      subject: (items.length === 1
        ? items[0].title
        : t('several', { count: items.length })
      ).replace(/\s+/g, ' '),
      text: items
        .map((item) => [item.title, item.body, link(item)].filter(Boolean).join('\n'))
        .concat(t('why'), stopUrl ? `${t('stop')}: ${stopUrl}` : [])
        .join('\n\n'),
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937;line-height:1.6">${items
        .map((item) => {
          const url = link(item)
          return `<div style="margin:0 0 20px"><p style="margin:0;font-weight:bold">${escapeHtml(item.title)}</p>
<p style="margin:4px 0 8px">${escapeHtml(item.body).replace(/\n/g, '<br>')}</p>${
            url ? `<a href="${escapeHtml(url)}" style="color:#047857">${escapeHtml(t(item.conversationId ? 'openChat' : 'seePacks'))}</a>` : ''
          }</div>`
        })
        .join('')}<p style="color:#6b7280;font-size:13px">${escapeHtml(t('why'))}${
        stopUrl ? ` <a href="${escapeHtml(stopUrl)}" style="color:#6b7280">${escapeHtml(t('stop'))}</a>` : ''
      }</p></div>`,
    })
    return true
  } catch (err) {
    console.error('[alerts] email failed:', err instanceof Error ? err.message : err)
    return false
  }
}
