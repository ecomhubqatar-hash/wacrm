import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { startDueBots } from '@/lib/flows/events'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export const maxDuration = 60

/**
 * POST /api/flows/wake — start bots for changes that just happened.
 *
 * Called by the browser after closing, reopening or assigning a chat and
 * after adding or editing a customer. It takes no input: the database
 * already queued what happened, so a caller can't make up events.
 */
export async function POST() {
  let userId: string
  try {
    userId = (await requireRole('agent')).userId
  } catch (err) {
    return toErrorResponse(err)
  }
  const limit = checkRateLimit(`flow-wake:${userId}`, { limit: 60, windowMs: 60_000 })
  if (!limit.success) return rateLimitResponse(limit)
  await startDueBots()
  return NextResponse.json({ ok: true })
}
