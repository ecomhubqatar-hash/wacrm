// The people who run this install (platform_admins, migration 065), as
// opposed to a workspace's own owner/admin roles. Server-only.

import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { createClient } from '@/lib/supabase/server'

/** The signed-in user's id when they run this install, otherwise null. */
export async function getPlatformAdminId(): Promise<string | null> {
  const { userId, isAdmin } = await whoIsAsking()
  return isAdmin ? userId : null
}

/** Throws unless the caller runs this install. Returns their user id. */
export async function requirePlatformAdmin(): Promise<string> {
  const { userId, isAdmin } = await whoIsAsking()
  if (!userId) throw new UnauthorizedError()
  if (!isAdmin) throw new ForbiddenError()
  return userId
}

async function whoIsAsking(): Promise<{ userId: string | null; isAdmin: boolean }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { userId: null, isAdmin: false }

  const [admin, login] = await Promise.all([
    supabaseAdmin().from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle(),
    // These routes read with the service role, so the database can't
    // refuse an unfinished login (migration 069) for them.
    supabase.rpc('login_is_complete'),
  ])
  // Fail closed, including when migration 065 hasn't been run yet.
  // PGRST202: migration 069 hasn't been run, so there are no login codes.
  const loginDone = login.data === true || login.error?.code === 'PGRST202'
  return { userId: user.id, isAdmin: loginDone && !admin.error && !!admin.data }
}
