// The people who run this install (platform_admins, migration 065), as
// opposed to a workspace's own owner/admin roles. Server-only.

import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { createClient } from '@/lib/supabase/server'

/** The signed-in user's id when they run this install, otherwise null. */
export async function getPlatformAdminId(): Promise<string | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null
  return (await isPlatformAdmin(user.id)) ? user.id : null
}

async function isPlatformAdmin(userId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin()
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
  // Fail closed, including when migration 065 hasn't been run yet.
  return !error && !!data
}

/** Throws unless the caller runs this install. Returns their user id. */
export async function requirePlatformAdmin(): Promise<string> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new UnauthorizedError()
  if (!(await isPlatformAdmin(user.id))) throw new ForbiddenError()
  return user.id
}
