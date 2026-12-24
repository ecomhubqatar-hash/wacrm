import type { SupabaseClient } from '@supabase/supabase-js'
import { getT } from '@/lib/i18n/translate'
import { hasAiAddon } from '@/lib/platform/plan'
import { alertRecipient, type AlertItem } from './alert'
import { loadTeam, recipientFor, type Recipient, type Team } from './team'
import { SETTINGS_COLUMNS, type AlertSettings, type AlertStep } from './types'
import { workingMinutes } from './working-hours'

const t = getT('AiRules.noReplyAlert')

/** A row of due_no_reply_alerts() in migration 076. */
export interface DueAlert {
  conversation_id: string
  account_id: string
  contact_id: string
  contact_name: string | null
  assigned_agent_id: string | null
  waiting_since: string
  step_id: string
  after_minutes: number
  recipient: AlertStep['to']
}

/** Who a step tells. Whoever has the chat, for 'assigned', else the manager. */
export function stepRecipient(
  due: Pick<DueAlert, 'recipient' | 'assigned_agent_id'>,
  team: Team,
): Recipient {
  return recipientFor(
    team,
    due.recipient === 'assigned' ? (due.assigned_agent_id ?? 'manager') : due.recipient,
  )
}

/** Whether the wait is long enough once closed hours are left out. */
export function waitedLongEnough(
  due: Pick<DueAlert, 'after_minutes' | 'waiting_since'>,
  settings: AlertSettings,
  now: Date,
): boolean {
  if (!settings.hours_only) return true // the query checked the clock
  return workingMinutes(new Date(due.waiting_since), now, settings) >= due.after_minutes
}

/** Sends every no-reply alert that is due. Returns how many. */
export async function sendNoReplyAlerts(db: SupabaseClient, now = new Date()): Promise<number> {
  const { data, error } = await db.rpc('due_no_reply_alerts', { p_now: now.toISOString() })
  if (error) throw new Error(`due_no_reply_alerts: ${error.message}`)

  const byAccount = new Map<string, DueAlert[]>()
  for (const due of (data ?? []) as DueAlert[]) {
    byAccount.set(due.account_id, [...(byAccount.get(due.account_id) ?? []), due])
  }

  let sent = 0
  for (const [accountId, dues] of byAccount) {
    try {
      sent += await alertAccount(db, accountId, dues, now)
    } catch (err) {
      // One workspace's trouble must not silence the others.
      console.error(`[no-reply alerts] account ${accountId} failed:`, err)
    }
  }
  return sent
}

async function alertAccount(
  db: SupabaseClient,
  accountId: string,
  dues: DueAlert[],
  now: Date,
): Promise<number> {
  if (!(await hasAiAddon(db, accountId))) return 0
  const { data, error } = await db
    .from('alert_settings')
    .select(SETTINGS_COLUMNS)
    .eq('account_id', accountId)
    .single()
  if (error) throw error
  const settings = data as unknown as AlertSettings

  const ready = dues.filter((due) => waitedLongEnough(due, settings, now))
  if (ready.length === 0) return 0
  const team = await loadTeam(db, accountId)

  const firstSteps = new Set(settings.plans.map((plan) => plan.steps[0]?.id))
  const perPerson = new Map<string, { recipient: Recipient; items: AlertItem[] }>()
  let sent = 0
  for (const due of ready) {
    // The primary key makes this the lock between overlapping timer runs.
    const { error: claimError } = await db.from('no_reply_alerts').insert({
      conversation_id: due.conversation_id,
      waiting_since: due.waiting_since,
      step_id: due.step_id,
    })
    if (claimError) {
      if (claimError.code !== '23505') {
        console.error('[no-reply alerts] claim failed:', claimError.message)
      }
      continue
    }

    const minutes = Math.floor((now.getTime() - Date.parse(due.waiting_since)) / 60_000)
    const waited =
      minutes < 120 ? t('minutes', { count: minutes }) : t('hours', { count: Math.floor(minutes / 60) })
    const recipient = stepRecipient(due, team)
    const key = recipient.kind === 'member' ? recipient.userId : recipient.contact.id
    const items = perPerson.get(key)?.items ?? []
    // Two steps that fall due together can be for the same person.
    if (!items.some((item) => item.conversationId === due.conversation_id)) {
      items.push({
        type: 'no_reply',
        conversationId: due.conversation_id,
        contactId: due.contact_id,
        title: t('title', { name: due.contact_name || t('someone') }),
        body: t(firstSteps.has(due.step_id) ? 'body' : 'bodyAgain', { waited }),
      })
    }
    perPerson.set(key, { recipient, items })
    sent += 1
  }
  for (const { recipient, items } of perPerson.values()) {
    await alertRecipient(db, accountId, recipient, team.managerId, items)
  }
  return sent
}
