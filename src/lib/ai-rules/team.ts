import type { SupabaseClient } from '@supabase/supabase-js'
import { contactIdOf, type AlertContact, type RulePerson } from './types'

/** With the token for the link that stops the emails. */
export type TeamContact = AlertContact & { token: string }

export interface Team {
  ownerId: string
  /** The chosen manager, or the owner when none is set or they left. */
  managerId: string
  memberIds: ReadonlySet<string>
  /** Addresses outside the team, by id. */
  contacts: ReadonlyMap<string, TeamContact>
}

/** Who an alert goes to: a member, or an address outside the team. */
export type Recipient =
  | { kind: 'member'; userId: string }
  | { kind: 'contact'; contact: TeamContact }

export async function loadTeam(db: SupabaseClient, accountId: string): Promise<Team> {
  const [members, account, settings, contacts] = await Promise.all([
    db.from('profiles').select('user_id').eq('account_id', accountId),
    db.from('accounts').select('owner_user_id').eq('id', accountId).single(),
    db.from('alert_settings').select('manager_id').eq('account_id', accountId).maybeSingle(),
    db.from('alert_contacts').select('id, name, email, status, token').eq('account_id', accountId),
  ])
  const error = members.error ?? account.error ?? settings.error
  if (error) throw error
  // Without the addresses the manager is told instead, which beats nobody.
  if (contacts.error) console.error('[alerts] loading addresses failed:', contacts.error.message)

  const memberIds = new Set((members.data as { user_id: string }[]).map((m) => m.user_id))
  const ownerId = account.data!.owner_user_id as string
  const manager = (settings.data as { manager_id: string | null } | null)?.manager_id
  return {
    ownerId,
    managerId: manager && memberIds.has(manager) ? manager : ownerId,
    memberIds,
    contacts: new Map(((contacts.data ?? []) as TeamContact[]).map((c) => [c.id, c])),
  }
}

/** The member's user id. Null when they have left the workspace, or for an address. */
export function personId(team: Team, person: RulePerson): string | null {
  if (person === 'manager') return team.managerId
  if (person === 'owner') return team.ownerId
  return team.memberIds.has(person) ? person : null
}

/**
 * Who hears about it. The manager steps in for a member who left and for
 * an address that hasn't confirmed or has stopped, so no alert gets lost.
 */
export function recipientFor(team: Team, person: RulePerson): Recipient {
  const contactId = contactIdOf(person)
  const contact = contactId === null ? undefined : team.contacts.get(contactId)
  if (contact?.status === 'confirmed') return { kind: 'contact', contact }
  return { kind: 'member', userId: personId(team, person) ?? team.managerId }
}
