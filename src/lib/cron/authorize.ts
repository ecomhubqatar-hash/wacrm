import { timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

function matches(supplied: string, expected: string | null | undefined): boolean {
  if (!expected) return false
  // Constant-time compare so the secret can't be recovered from response
  // times. The length check is required by timingSafeEqual and leaks
  // only the length.
  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * May this request run a cron endpoint? Accepts, in the `x-cron-secret`
 * header, either AUTOMATION_CRON_SECRET (an outside pinger) or the token
 * the database made for its own timer (migration 068, bot-timer.sql).
 */
export async function isCronRequest(
  request: Request,
  admin: SupabaseClient,
): Promise<boolean> {
  const supplied = request.headers.get('x-cron-secret') ?? ''
  if (!supplied) return false
  if (matches(supplied, process.env.AUTOMATION_CRON_SECRET)) return true
  const { data } = await admin.from('bot_timer_token').select('token').maybeSingle()
  return matches(supplied, (data as { token?: string } | null)?.token)
}
