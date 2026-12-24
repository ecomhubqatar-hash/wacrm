import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { AiError, type AiConfig } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'
import type { DraftTargets } from './ask'
import type { AlertContact } from './types'

/** Without the token, which must not leave the server. */
export const CONTACT_COLUMNS = 'id, name, email, status'

const t = getT('AiRules.errors')

export function bad(key: string, status = 400): NextResponse {
  return NextResponse.json({ error: t(key) }, { status })
}

/** Needs the service role: members can't read the addresses themselves. */
export async function loadTargets(db: SupabaseClient, accountId: string): Promise<DraftTargets> {
  const [members, tags, contacts] = await Promise.all([
    db.from('profiles').select('user_id, full_name').eq('account_id', accountId).order('created_at'),
    db.from('tags').select('id, name').eq('account_id', accountId).order('name'),
    db.from('alert_contacts').select(CONTACT_COLUMNS).eq('account_id', accountId).order('created_at'),
  ])
  const error = members.error ?? tags.error ?? contacts.error
  if (error) throw error
  return {
    members: (members.data as { user_id: string; full_name: string | null }[]).map((m) => ({
      id: m.user_id,
      name: m.full_name?.trim() || t('unnamed'),
    })),
    tags: tags.data as DraftTargets['tags'],
    contacts: contacts.data as AlertContact[],
  }
}

export function targetIds({ members, tags, contacts }: DraftTargets) {
  return {
    memberIds: new Set(members.map((m) => m.id)),
    tagIds: new Set(tags.map((tag) => tag.id)),
    contactIds: new Set(contacts.map((c) => c.id)),
  }
}

/**
 * The AI, for writing or trying a rule. Uses the workspace's small daily
 * allowance for that, so call it only once the request has been checked.
 */
export async function aiForSetup(accountId: string): Promise<AiConfig | NextResponse> {
  const admin = supabaseAdmin()
  const config = await loadAiConfig(admin, accountId, { use: 'rules' })
  if (!config) return bad('noAi', 409)
  const { data, error } = await admin.rpc('claim_ai_setup', { p_account: accountId })
  if (error) throw error
  return data === true ? config : bad('setupLimit', 429)
}

/**
 * Runs an AI call for writing or trying a rule. On the platform owner's
 * key, its errors are only logged: they can describe that key.
 */
export async function askForSetup<T>(config: AiConfig, call: Promise<T>): Promise<T> {
  try {
    return await call
  } catch (err) {
    if (!config.managed || (err instanceof AiError && err.code === 'bad_answer')) throw err
    console.error('[ai rules] shared key call failed:', err)
    throw new AiError(getT('Api')('ai.temporarilyUnavailable'), { code: 'unavailable', status: 503 })
  }
}

export function aiErrorResponse(err: unknown): NextResponse | null {
  return err instanceof AiError
    ? NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    : null
}
