import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { buildConversationContext } from '@/lib/ai/context'
import { claimAiCredits, giveBackAiCredits } from '@/lib/ai/credits'
import { logAiUsage } from '@/lib/ai/usage'
import { getT } from '@/lib/i18n/translate'
import { hasAiAddon } from '@/lib/platform/plan'
import { alertPerson } from './alert'
import { applyActions, type Noticed } from './apply'
import { readChat } from './ask'
import { loadTeam } from './team'
import type { AiRule } from './types'

const t = getT('AiRules.event')

/** People send a thought in several messages. Wait, then read them once. */
const SETTLE_MS = 8_000
/** The same rule stays quiet on the same chat for this long. */
const QUIET_MS = 24 * 60 * 60_000

interface Inbound {
  accountId: string
  conversationId: string
  contactId: string
  /** The platform's id of the message that just arrived. */
  messageId: string
}

/**
 * Checks a chat against the workspace's rules after a customer message.
 * Run it inside `after()`. Never throws: a failing AI call must not
 * affect the message itself.
 */
export async function watchInbound(
  inbound: Inbound,
  db: SupabaseClient = supabaseAdmin(),
  settleMs = SETTLE_MS,
): Promise<void> {
  try {
    await watch(inbound, db, settleMs)
  } catch (err) {
    console.error('[ai rules] reading a chat failed:', err)
  }
}

async function watch(inbound: Inbound, db: SupabaseClient, settleMs: number): Promise<void> {
  const { accountId, conversationId, contactId } = inbound
  const { data: ruleRows, error } = await db
    .from('ai_rules')
    .select('id, name, when_text, actions, status')
    .eq('account_id', accountId)
    .neq('status', 'paused')
    .order('created_at')
  // An error includes "migration 071 hasn't been run yet".
  if (error || !ruleRows?.length) return

  const config = await loadAiConfig(db, accountId, { use: 'rules' })
  if (!config) return

  await new Promise((resolve) => setTimeout(resolve, settleMs))
  if (!(await hasNewText(db, inbound, settleMs))) return

  const { data: recent, error: recentError } = await db
    .from('ai_rule_events')
    .select('rule_id')
    .eq('conversation_id', conversationId)
    .gte('created_at', new Date(Date.now() - QUIET_MS).toISOString())
  if (recentError) throw recentError
  const quiet = new Set((recent ?? []).map((r) => r.rule_id))
  const rules = (ruleRows as AiRule[]).filter((r) => !quiet.has(r.id))
  if (rules.length === 0) return

  const messages = await buildConversationContext(db, conversationId)
  if (!messages.some((m) => m.role === 'user')) return

  const { data: allowed, error: claimError } = await db.rpc('claim_ai_read', {
    p_account: accountId,
  })
  if (claimError) throw claimError
  if (allowed !== true) return

  // One credit per check, however many messages were sent together.
  if (!(await claimAiCredits(accountId, config.managed, 'pack'))) return

  let reading
  try {
    reading = await readChat(config, rules, messages)
  } catch (err) {
    await giveBackAiCredits(accountId, config.managed, 'pack')
    throw err
  }
  await logAiUsage(db, {
    accountId,
    conversationId,
    mode: 'rules',
    provider: config.provider,
    model: config.model,
    usage: reading.usage,
  })
  // It was open a moment ago, so this check took the last trial credit.
  const trialEnded = config.managed && !(await hasAiAddon(db, accountId))
  if (trialEnded) await tellTrialEnded(db, accountId)
  if (reading.matches.length === 0) return

  const [team, contact] = await Promise.all([
    loadTeam(db, accountId),
    db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle(),
  ])
  const name = contact.data?.name?.trim() || contact.data?.phone || t('someone')

  for (const match of reading.matches) {
    const rule = rules[match.index]
    const noticed: Noticed = {
      accountId,
      conversationId,
      contactId,
      title: t('title', { rule: rule.name, name }),
      body: [match.reason, reading.summary].filter(Boolean).join('\n'),
      actions: rule.actions,
    }
    const auto = rule.status === 'auto'
    const done = auto && (await applyActions(db, noticed, team))
    const { error: insertError } = await db.from('ai_rule_events').insert({
      account_id: accountId,
      conversation_id: conversationId,
      contact_id: contactId,
      rule_id: rule.id,
      rule_name: rule.name,
      actions: rule.actions,
      reason: match.reason,
      summary: reading.summary,
      status: auto ? (done ? 'done' : 'failed') : 'suggested',
    })
    if (insertError) throw insertError
    if (!auto) {
      await alertPerson(
        db,
        accountId,
        team.managerId,
        [
          {
            type: 'ai_rule',
            conversationId,
            contactId,
            title: t('suggestionTitle', { rule: rule.name, name }),
            body: noticed.body,
          },
        ],
        { email: false },
      )
    }
  }
}

async function tellTrialEnded(db: SupabaseClient, accountId: string): Promise<void> {
  const { managerId } = await loadTeam(db, accountId)
  const text = getT('AiRules.trialEnded')
  await alertPerson(db, accountId, managerId, [
    {
      type: 'ai_trial_ended',
      conversationId: null,
      contactId: null,
      title: text('title'),
      body: text('body'),
    },
  ])
}

/**
 * False when a newer customer message arrived (its own run reads them
 * all), or when nothing readable came in, such as a photo or voice note
 * by itself.
 */
async function hasNewText(
  db: SupabaseClient,
  { conversationId, messageId }: Inbound,
  settleMs: number,
): Promise<boolean> {
  const { data, error } = await db
    .from('messages')
    .select('message_id, content_type, content_text, created_at')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(10)
  if (error) throw error
  if (!data?.length || data[0].message_id !== messageId) return false
  const from = Date.parse(data[0].created_at) - settleMs
  return data.some(
    (m) =>
      m.content_type === 'text' && m.content_text?.trim() && Date.parse(m.created_at) >= from,
  )
}
