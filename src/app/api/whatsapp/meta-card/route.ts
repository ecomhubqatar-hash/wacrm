import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { decrypt } from '@/lib/whatsapp/encryption'
import { hasPaymentMethod } from '@/lib/whatsapp/meta-api'

/**
 * Whether the workspace has added a card for Meta's message fees.
 *
 *   not_connected  no working WhatsApp number yet
 *   missing        an account has no card; waba_id says which one
 *   added          every account has one
 *   unknown        Meta couldn't tell us
 *
 * The card itself is added on Meta's website and never reaches the CRM.
 */
export interface MetaCardStatus {
  state: 'not_connected' | 'missing' | 'added' | 'unknown'
  /** The WhatsApp account to open in Meta's WhatsApp Manager. */
  waba_id: string | null
}

const reply = (body: MetaCardStatus) => NextResponse.json(body)

export async function GET() {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`meta-card:${userId}`, RATE_LIMITS.whatsappHealth)
    if (!limit.success) return rateLimitResponse(limit)

    const { data, error } = await supabase
      .from('whatsapp_config')
      .select('waba_id, access_token')
      .eq('account_id', accountId)
      .eq('status', 'connected')
      .order('is_default', { ascending: false })
    if (error) {
      console.error('[whatsapp/meta-card] reading numbers failed:', error.message)
      return reply({ state: 'unknown', waba_id: null })
    }
    const numbers = data as Array<{ waba_id: string | null; access_token: string }>
    if (numbers.length === 0) return reply({ state: 'not_connected', waba_id: null })

    // Numbers can share a WhatsApp account, and the card belongs to the
    // account. The main number's account comes first.
    const accounts = new Map<string, string>()
    for (const n of numbers) {
      if (n.waba_id && !accounts.has(n.waba_id)) accounts.set(n.waba_id, n.access_token)
    }
    const checks = await Promise.all(
      [...accounts].map(async ([wabaId, token]) => {
        try {
          return { wabaId, card: await hasPaymentMethod({ wabaId, accessToken: decrypt(token) }) }
        } catch (err) {
          console.error('[whatsapp/meta-card] lookup failed:', err instanceof Error ? err.message : err)
          return { wabaId, card: null }
        }
      }),
    )

    const missing = checks.find((c) => c.card === false)
    if (missing) return reply({ state: 'missing', waba_id: missing.wabaId })
    const failed = checks.find((c) => c.card === null)
    if (failed || checks.length === 0) {
      return reply({ state: 'unknown', waba_id: failed?.wabaId ?? null })
    }
    return reply({ state: 'added', waba_id: checks[0].wabaId })
  } catch (err) {
    return toErrorResponse(err)
  }
}
