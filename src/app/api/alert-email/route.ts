import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit'

/**
 * Body: { token, agree }. For people outside the team, from the link in
 * their email: the token is what proves the address is theirs. Not done by
 * opening the link, because mail scanners open links too.
 */
export async function POST(request: Request) {
  const limit = checkRateLimit(`alert-email:${getClientIp(request)}`, {
    limit: 20,
    windowMs: 60_000,
  })
  if (!limit.success) return rateLimitResponse(limit)

  const body = await request.json().catch(() => null)
  if (typeof body?.token !== 'string' || typeof body.agree !== 'boolean') {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  const status = body.agree ? 'confirmed' : 'stopped'
  const { data, error } = await supabaseAdmin()
    .from('alert_contacts')
    .update({ status })
    .eq('token', body.token)
    .select('id')
  if (error) {
    console.error('[alert-email] saving a choice failed:', error.message)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
  if (!data.length) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ status })
}
