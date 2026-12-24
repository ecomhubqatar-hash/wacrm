import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { AiError, type AiConfig } from '@/lib/ai/types'
import { ForbiddenError, requireRole, type AccountContext } from '@/lib/auth/account'
import type { AccountRole } from '@/lib/auth/roles'
import { getT } from '@/lib/i18n/translate'
import { hasAiAddon } from '@/lib/platform/plan'
import type { DraftTargets } from './ask'

const t = getT('AiRules.errors')

export function bad(key: string, status = 400): NextResponse {
  return NextResponse.json({ error: t(key) }, { status })
}

/** The caller, in a workspace that has the AI add-on. */
export async function requireAi(min: AccountRole): Promise<AccountContext> {
  const ctx = await requireRole(min)
  if (!(await hasAiAddon(supabaseAdmin(), ctx.accountId))) throw new ForbiddenError(t('locked'))
  return ctx
}

export async function loadTargets(db: SupabaseClient, accountId: string): Promise<DraftTargets> {
  const [members, tags] = await Promise.all([
    db.from('profiles').select('user_id, full_name').eq('account_id', accountId).order('created_at'),
    db.from('tags').select('id, name').eq('account_id', accountId).order('name'),
  ])
  if (members.error ?? tags.error) throw members.error ?? tags.error
  return {
    members: (members.data as { user_id: string; full_name: string | null }[]).map((m) => ({
      id: m.user_id,
      name: m.full_name?.trim() || t('unnamed'),
    })),
    tags: tags.data as DraftTargets['tags'],
  }
}

export function targetIds({ members, tags }: DraftTargets) {
  return {
    memberIds: new Set(members.map((m) => m.id)),
    tagIds: new Set(tags.map((tag) => tag.id)),
  }
}

/**
 * The AI, for writing or trying a rule. Uses the workspace's small daily
 * allowance for that, so call it only once the request has been checked.
 */
export async function aiForSetup(accountId: string): Promise<AiConfig | NextResponse> {
  const admin = supabaseAdmin()
  const config = await loadAiConfig(admin, accountId)
  if (!config) return bad('noAi', 409)
  const { data, error } = await admin.rpc('claim_ai_setup', { p_account: accountId })
  if (error) throw error
  return data === true ? config : bad('setupLimit', 429)
}

export function aiErrorResponse(err: unknown): NextResponse | null {
  return err instanceof AiError
    ? NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    : null
}
