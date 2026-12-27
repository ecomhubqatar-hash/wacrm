import { NextResponse } from 'next/server'

import { skipCashConfig } from '@/lib/skipcash/client'
import { findPayment, settle } from '@/lib/skipcash/settle'

/**
 * GET ?id=… — where SkipCash sends the client after paying. Looks up the
 * payment right away, so the CRM is open when they land. The address itself
 * proves nothing, so it isn't believed.
 */
export async function GET(request: Request) {
  let result = 'waiting'
  try {
    const config = skipCashConfig()
    const payment = config && (await findPayment(new URL(request.url).searchParams.get('id')))
    if (payment && (await settle(config, payment))) result = payment.test ? 'test' : 'paid'
  } catch (error) {
    // SkipCash's own message, or "check again", will finish it.
    console.error('[billing/checkout] return failed:', error)
  }
  // Relative, so it works behind any proxy, like /auth/callback.
  return new NextResponse(null, {
    status: 303,
    headers: { Location: `/settings?tab=billing&payment=${result}` },
  })
}
