import { NextResponse } from 'next/server'

import { isSignedBySkipCash, skipCashConfig } from '@/lib/skipcash/client'
import { findPayment, settle } from '@/lib/skipcash/settle'

/**
 * POST: SkipCash says something happened to a payment. The message is only
 * a hint to go and look: settle() reads the payment from SkipCash. Anything
 * but a 200 makes SkipCash send it again later.
 */
export async function POST(request: Request) {
  const config = skipCashConfig()
  if (!config) return NextResponse.json({ error: 'Not set up' }, { status: 503 })

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (
    !body ||
    typeof body !== 'object' ||
    !isSignedBySkipCash(body, request.headers.get('authorization'), config.webhookKey)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const payment = await findPayment(body.PaymentId)
    // The same SkipCash account can take payments for other things.
    if (payment) await settle(config, payment)
    return NextResponse.json({})
  } catch (error) {
    console.error('[billing/webhook] failed:', error)
    return NextResponse.json({ error: 'Try again' }, { status: 500 })
  }
}
