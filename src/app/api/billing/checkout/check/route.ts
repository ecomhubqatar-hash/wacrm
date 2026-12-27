import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { skipCashConfig } from '@/lib/skipcash/client'
import { ONLINE_PAYMENT_COLUMNS, settle, type OnlinePayment } from '@/lib/skipcash/settle'

const DAYS = 7

/**
 * POST: "I have paid, check again". Asks SkipCash about the workspace's
 * latest unpaid card payments, in case its message never reached us.
 */
export async function POST() {
  try {
    const { accountId } = await requireRole('admin', { allowLocked: true })
    const config = skipCashConfig()
    if (!config) return NextResponse.json({ paid: false })
    const limit = checkRateLimit(`checkout-check:${accountId}`, { limit: 10, windowMs: 60_000 })
    if (!limit.success) return rateLimitResponse(limit)

    const { data, error } = await supabaseAdmin()
      .from('online_payments')
      .select(ONLINE_PAYMENT_COLUMNS)
      .eq('account_id', accountId)
      .is('paid_at', null)
      .not('gateway_id', 'is', null)
      .gte('created_at', new Date(Date.now() - DAYS * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(5)
    if (error) console.error('[billing/checkout] check failed:', error)
    const results = await Promise.allSettled(
      ((data ?? []) as OnlinePayment[]).map((payment) => settle(config, payment)),
    )
    for (const r of results) {
      if (r.status === 'rejected') console.error('[billing/checkout] check failed:', r.reason)
    }
    return NextResponse.json({
      paid: results.some((r) => r.status === 'fulfilled' && r.value),
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}
