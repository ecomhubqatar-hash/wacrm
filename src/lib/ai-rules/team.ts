import type { SupabaseClient } from '@supabase/supabase-js'
import type { RulePerson } from './types'

export interface Team {
  ownerId: string
  /** The chosen manager, or the owner when none is set or they left. */
  managerId: string
  memberIds: ReadonlySet<string>
}

export async function loadTeam(db: SupabaseClient, accountId: string): Promise<Team> {
  const [members, account, settings] = await Promise.all([
    db.from('profiles').select('user_id').eq('account_id', accountId),
    db.from('accounts').select('owner_user_id').eq('id', accountId).single(),
    db.from('alert_settings').select('manager_id').eq('account_id', accountId).maybeSingle(),
  ])
  const error = members.error ?? account.error ?? settings.error
  if (error) throw error

  const memberIds = new Set((members.data as { user_id: string }[]).map((m) => m.user_id))
  const ownerId = account.data!.owner_user_id as string
  const manager = (settings.data as { manager_id: string | null } | null)?.manager_id
  return {
    ownerId,
    managerId: manager && memberIds.has(manager) ? manager : ownerId,
    memberIds,
  }
}

/** Null when the person has left the workspace. */
export function personId(team: Team, person: RulePerson): string | null {
  if (person === 'manager') return team.managerId
  if (person === 'owner') return team.ownerId
  return team.memberIds.has(person) ? person : null
}
