import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { requirePlatformAdmin } from '@/lib/platform/admin'

const t = getT('Api')

const METHODS = ['cash', 'bank_transfer', 'other']

/**
 * POST { amount, months, method } — record a payment taken outside the
 * CRM. Opens the client and moves its paid-until date forward. With 0
 * months (extras added before the renewal date) the payment is only written down.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ accountId: string }> },
) {
  try {
    const adminId = await requirePlatformAdmin()
    const { accountId } = await context.params
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
    const { amount, months, method } = body

    if (
      typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount >= 1e9 ||
      typeof months !== 'number' || !Number.isInteger(months) || months < 0 || months > 36 ||
      typeof method !== 'string' || !METHODS.includes(method)
    ) {
      return NextResponse.json({ error: t('platform.invalidPayment') }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin().rpc('record_client_payment', {
      p_account_id: accountId,
      p_amount: amount,
      p_months: months,
      p_method: method,
      p_reference: null,
      p_recorded_by: adminId,
    })
    if (error) {
      if (error.code === '23503' || error.code === '22P02') {
        return NextResponse.json({ error: t('platform.clientNotFound') }, { status: 404 })
      }
      console.error('[platform/payments] save failed:', error)
      return NextResponse.json({ error: t('platform.saveFailed') }, { status: 500 })
    }
    if (months === 0) return NextResponse.json({})
    return NextResponse.json({
      status: 'active',
      paid_until: data as string,
      billing_period: months < 12 ? 'monthly' : 'yearly',
      requested_period: null,
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}
