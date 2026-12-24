import type { SupabaseClient } from '@supabase/supabase-js'
import { sendMail, smtpConfig } from '@/lib/email/smtp'
import { getT } from '@/lib/i18n/translate'
import { contactLink, escapeHtml, siteUrl } from './alert'
import { contactPerson, type AiRule, type AlertContact, type AlertPlan } from './types'

const t = getT('AiRules.confirmEmail')

export type ConfirmationResult = 'sent' | 'no_mailbox' | 'limit' | 'failed'

/**
 * Asks an address whether it wants a workspace's alerts. Alerts carry
 * customers' names and what they wrote, so a typing mistake must not send
 * them to a stranger.
 */
export async function sendConfirmation(
  db: SupabaseClient,
  accountId: string,
  contact: AlertContact & { token: string },
): Promise<ConfirmationResult> {
  const config = smtpConfig()
  const site = siteUrl()
  if (!config || !site) return 'no_mailbox'
  const { data: allowed, error } = await db.rpc('claim_alert_confirmation', { p_account: accountId })
  if (error) throw error
  if (allowed !== true) return 'limit'

  const { data: account, error: accountError } = await db
    .from('accounts')
    .select('name')
    .eq('id', accountId)
    .single()
  if (accountError) throw accountError
  const url = contactLink(site, contact.token)
  const lines = [t('body', { workspace: account.name }), t('ignore')]
  try {
    await sendMail(config, {
      to: contact.email,
      subject: t('subject', { workspace: account.name }).replace(/\s+/g, ' '),
      text: [lines[0], url, lines[1]].join('\n\n'),
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937;line-height:1.6"><p>${escapeHtml(lines[0])}</p>
<p><a href="${escapeHtml(url)}" style="color:#047857;font-weight:bold">${escapeHtml(t('button'))}</a></p>
<p style="color:#6b7280;font-size:13px">${escapeHtml(lines[1])}</p></div>`,
    })
    return 'sent'
  } catch (err) {
    console.error('[alerts] confirmation email failed:', err instanceof Error ? err.message : err)
    return 'failed'
  }
}

/** Whether a rule or an alert step still points at the address. */
export function isContactUsed(
  id: string,
  rules: Pick<AiRule, 'actions'>[],
  plans: AlertPlan[],
): boolean {
  const person = contactPerson(id)
  return (
    rules.some((rule) => rule.actions.some((a) => a.type === 'notify' && a.to === person)) ||
    plans.some((plan) => plan.steps.some((step) => step.to === person))
  )
}
