import type { SupabaseClient } from '@supabase/supabase-js'
import { getT } from '@/lib/i18n/translate'
import { hasAiAddon, isWorkspaceOpen } from '@/lib/platform/plan'
import { alertPerson, type AlertItem } from './alert'
import { loadTeam, type Team } from './team'
import { SETTINGS_COLUMNS, type AlertSettings } from './types'
import { workingMinutes } from './working-hours'

const t = getT('AiRules.noReplyAlert')

/** A row of due_no_reply_alerts() in migration 071. */
export interface DueAlert {
  conversation_id: string
  account_id: string
  contact_id: string
  contact_name: string | null
  assigned_agent_id: string | null
  waiting_since: string
  /** 1 = the person on the chat, 2 = the manager as well. */
  step: 1 | 2
  first_user_id: string | null
}

/**
 * Who to tell. Step 1: whoever has the chat, else the manager. Step 2:
 * the manager, or the owner if the manager was the first to be told.
 * Null when that would tell the same person twice.
 */
export function alertRecipient(
  due: Pick<DueAlert, 'step' | 'assigned_agent_id' | 'first_user_id'>,
  team: Team,
): string | null {
  if (due.step === 1) {
    const agent = due.assigned_agent_id
    return agent && team.memberIds.has(agent) ? agent : team.managerId
  }
  return [team.managerId, team.ownerId].find((id) => id !== due.first_user_id) ?? null
}

/** Whether the wait is long enough once closed hours are left out. */
export function waitedLongEnough(
  due: Pick<DueAlert, 'step' | 'waiting_since'>,
  settings: AlertSettings,
  now: Date,
): boolean {
  if (!settings.hours_only) return true // the query checked the clock
  const needed =
    settings.no_reply_minutes + (due.step === 2 ? (settings.manager_after_minutes ?? 0) : 0)
  return workingMinutes(new Date(due.waiting_since), now, settings) >= needed
}

/** Sends every no-reply alert that is due. Returns how many chats. */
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
  if (!(await isWorkspaceOpen(db, accountId)) || !(await hasAiAddon(db, accountId))) return 0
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

  const perPerson = new Map<string, AlertItem[]>()
  let sent = 0
  for (const due of ready) {
    const userId = alertRecipient(due, team)
    // The primary key makes this the lock between overlapping timer runs.
    const { error: claimError } = await db.from('no_reply_alerts').insert({
      conversation_id: due.conversation_id,
      waiting_since: due.waiting_since,
      step: due.step,
      user_id: userId,
    })
    if (claimError) {
      if (claimError.code !== '23505') {
        console.error('[no-reply alerts] claim failed:', claimError.message)
      }
      continue
    }
    if (!userId) continue

    const minutes = Math.floor((now.getTime() - Date.parse(due.waiting_since)) / 60_000)
    const waited =
      minutes < 120 ? t('minutes', { count: minutes }) : t('hours', { count: Math.floor(minutes / 60) })
    perPerson.set(userId, [
      ...(perPerson.get(userId) ?? []),
      {
        type: 'no_reply',
        conversationId: due.conversation_id,
        contactId: due.contact_id,
        title: t('title', { name: due.contact_name || t('someone') }),
        body: t(due.step === 1 ? 'body' : 'bodyManager', { waited }),
      },
    ])
    sent += 1
  }
  for (const [userId, items] of perPerson) await alertPerson(db, accountId, userId, items)
  return sent
}
