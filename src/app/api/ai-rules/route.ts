import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { bad, loadTargets, targetIds } from '@/lib/ai-rules/server'
import {
  DEFAULT_SETTINGS,
  MAX_RULES,
  SETTINGS_COLUMNS,
  type AiRule,
  type AiRuleEvent,
  type AlertContact,
  type AlertSettings,
} from '@/lib/ai-rules/types'
import { currentPlans, parseDraft } from '@/lib/ai-rules/validate'
import { getCurrentAccount, requireAi, toErrorResponse } from '@/lib/auth/account'
import { canEditSettings } from '@/lib/auth/roles'
import { smtpConfig } from '@/lib/email/smtp'
import { loadAiAccess } from '@/lib/platform/plan'

export type AiRulesInfo =
  | { state: 'locked' | 'needs_update' }
  | {
      state: 'ready'
      can_edit: boolean
      settings: AlertSettings
      rules: AiRule[]
      events: (AiRuleEvent & { contact_name: string | null })[]
      members: { id: string; name: string }[]
      tags: { id: string; name: string }[]
      contacts: AlertContact[]
      /** An AI key is set up and switched on. */
      ai_ready: boolean
      /** Runs on the platform owner's key, so there is nothing for them to set up. */
      ai_shared: boolean
      /** The server has a mailbox to send from. */
      email_ready: boolean
      /** The timer behind the no-reply alerts ran in the last five minutes. */
      timer_ok: boolean
      reads_today: number
    }

const RULE_COLUMNS = 'id, name, when_text, actions, status'

export async function GET() {
  try {
    const { supabase, accountId, role } = await getCurrentAccount()
    const admin = supabaseAdmin()
    const access = await loadAiAccess(admin, accountId, 'pack')
    if (!access.unlocked) {
      return NextResponse.json({ state: 'locked' } satisfies AiRulesInfo)
    }

    const today = new Date().toISOString().slice(0, 10)
    const [settings, rules, events, targets, ai, timer, usage] = await Promise.all([
      supabase.from('alert_settings').select(SETTINGS_COLUMNS).eq('account_id', accountId).maybeSingle(),
      supabase.from('ai_rules').select(RULE_COLUMNS).eq('account_id', accountId).order('created_at'),
      supabase
        .from('ai_rule_events')
        .select(
          'id, conversation_id, contact_id, rule_name, actions, reason, summary, status, created_at, contact:contacts(name, phone)',
        )
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(50),
      loadTargets(admin, accountId).catch((error: { code?: string }) => ({ error })),
      // A key that can't be read counts as not set up.
      loadAiConfig(admin, accountId, { use: 'rules' }).catch(() => null),
      admin.from('alert_timer').select('last_ran_at').maybeSingle(),
      admin.from('alert_usage').select('reads').eq('account_id', accountId).eq('day', today).maybeSingle(),
    ])

    // A table or column isn't there yet: the app was updated before the database.
    const targetsError = 'error' in targets ? targets.error : null
    if (
      [rules.error, settings.error, targetsError].some((e) =>
        ['42P01', '42703', 'PGRST205'].includes(e?.code ?? ''),
      )
    ) {
      return NextResponse.json({ state: 'needs_update' } satisfies AiRulesInfo)
    }
    if ('error' in targets) throw targets.error
    const error = settings.error ?? rules.error ?? events.error ?? timer.error ?? usage.error
    if (error) throw error

    const saved = (settings.data as AlertSettings | null) ?? DEFAULT_SETTINGS
    const lastRan = timer.data?.last_ran_at as string | null | undefined
    return NextResponse.json({
      state: 'ready',
      can_edit: canEditSettings(role),
      settings: { ...saved, plans: currentPlans(saved.plans, targetIds(targets)) },
      rules: rules.data as AiRule[],
      events: (events.data as unknown as EventRow[]).map(({ contact, ...event }) => ({
        ...event,
        contact_name: contact?.name?.trim() || contact?.phone || null,
      })),
      ...targets,
      ai_ready: ai !== null,
      ai_shared: access.managed,
      email_ready: smtpConfig() !== null,
      timer_ok: !!lastRan && Date.now() - Date.parse(lastRan) < 5 * 60_000,
      reads_today: (usage.data?.reads as number | undefined) ?? 0,
    } satisfies AiRulesInfo)
  } catch (err) {
    return toErrorResponse(err)
  }
}

type EventRow = AiRuleEvent & { contact: { name: string | null; phone: string | null } | null }

/** Adds a rule. New rules only suggest until someone changes that. */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireAi('admin')
    const db = supabaseAdmin()
    const draft = parseDraft(
      await request.json().catch(() => null),
      targetIds(await loadTargets(db, accountId)),
    )
    if (!draft) return bad('invalidRule')

    const { count, error: countError } = await db
      .from('ai_rules')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
    if (countError) throw countError
    if ((count ?? 0) >= MAX_RULES) return bad('tooManyRules', 409)

    const { data, error } = await db
      .from('ai_rules')
      .insert({ ...draft, account_id: accountId, created_by: userId, status: 'suggest' })
      .select(RULE_COLUMNS)
      .single()
    if (error) throw error
    return NextResponse.json({ rule: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
