import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { sendNoReplyAlerts } from '@/lib/ai-rules/no-reply'

export const maxDuration = 60

function matches(supplied: string, expected: string | null | undefined): boolean {
  if (!expected) return false
  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Sends the no-reply alerts that are due. Called every minute by
 * supabase/alert-timer.sql with the token the database made for it, or by
 * an outside pinger with AUTOMATION_CRON_SECRET.
 */
export async function GET(request: Request) {
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const db = supabaseAdmin()
  const { data: timer } = await db.from('alert_timer').select('token').maybeSingle()
  const fromOutside = matches(supplied, process.env.AUTOMATION_CRON_SECRET)
  if (!fromOutside && !matches(supplied, timer?.token)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // The database timer notes this itself, also when nothing was due.
  if (fromOutside) {
    await db.from('alert_timer').update({ last_ran_at: new Date().toISOString() }).eq('id', true)
  }
  try {
    return NextResponse.json({ alerted: await sendNoReplyAlerts(db) })
  } catch (err) {
    console.error('[ai-rules cron] failed:', err)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
