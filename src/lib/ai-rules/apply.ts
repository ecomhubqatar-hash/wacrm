import type { SupabaseClient } from '@supabase/supabase-js'
import { addContactTagAndDispatch } from '@/lib/contacts/tag-events'
import { alertPerson } from './alert'
import { personId, type Team } from './team'
import type { RuleAction } from './types'

export interface Noticed {
  accountId: string
  conversationId: string
  contactId: string | null
  /** Already includes the customer's name. */
  title: string
  body: string
  actions: RuleAction[]
}

/** Carries out a rule's actions. False when at least one couldn't be done. */
export async function applyActions(
  db: SupabaseClient,
  noticed: Noticed,
  team: Team,
): Promise<boolean> {
  let ok = true
  for (const action of noticed.actions) {
    try {
      if (!(await applyAction(db, noticed, action, team))) ok = false
    } catch (err) {
      console.error(`[ai rules] ${action.type} failed:`, err)
      ok = false
    }
  }
  return ok
}

async function applyAction(
  db: SupabaseClient,
  noticed: Noticed,
  action: RuleAction,
  team: Team,
): Promise<boolean> {
  const { accountId, conversationId, contactId } = noticed
  switch (action.type) {
    case 'assign': {
      const userId = personId(team, action.to)
      if (!userId) return false
      return updateChat(db, accountId, conversationId, { assigned_agent_id: userId })
    }
    case 'pause_ai':
      return updateChat(db, accountId, conversationId, { ai_autoreply_disabled: true })
    case 'tag':
      if (!contactId) return false
      await addContactTagAndDispatch({
        db,
        accountId,
        contactId,
        tagId: action.tag_id,
        context: { conversation_id: conversationId },
      })
      return true
    case 'notify': {
      const userId = personId(team, action.to)
      if (!userId) return false
      await alertPerson(db, accountId, userId, [
        { type: 'ai_rule', conversationId, contactId, title: noticed.title, body: noticed.body },
      ])
      return true
    }
  }
}

async function updateChat(
  db: SupabaseClient,
  accountId: string,
  conversationId: string,
  values: Record<string, unknown>,
): Promise<boolean> {
  const { error } = await db
    .from('conversations')
    .update(values)
    .eq('id', conversationId)
    .eq('account_id', accountId)
  if (error) throw error
  return true
}
