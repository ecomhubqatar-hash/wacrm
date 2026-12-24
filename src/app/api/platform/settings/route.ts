import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { requirePlatformAdmin } from '@/lib/platform/admin'
import { parsePrice } from '@/lib/platform/price'
import { SETTINGS_COLUMNS, type PlatformSettings } from '@/lib/platform/plan'

const t = getT('Api')

/** GET: prices and payment details shown to clients. */
export async function GET() {
  try {
    await requirePlatformAdmin()
    const { data, error } = await supabaseAdmin()
      .from('platform_settings')
      .select(SETTINGS_COLUMNS)
      .single()
    if (error) {
      console.error('[platform/settings] load failed:', error)
      return NextResponse.json({ error: t('platform.loadFailed') }, { status: 500 })
    }
    return NextResponse.json(data)
  } catch (error) {
    return toErrorResponse(error)
  }
}

/** PUT: replaces all but the AI ones, which /api/platform/ai-packs saves. */
export async function PUT(request: Request) {
  try {
    await requirePlatformAdmin()
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>

    const yearly = parsePrice(body.yearly_price)
    const monthly = parsePrice(body.monthly_price)
    const trialDays = body.trial_days
    const extra = parsePrice(body.extra_number_price)
    const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : ''
    // Accept "+974 5555 5555" and store the digits wa.me links need.
    const phone =
      typeof body.contact_whatsapp === 'string'
        ? body.contact_whatsapp.replace(/[\s()+-]/g, '')
        : ''
    const instructions =
      typeof body.payment_instructions === 'string' ? body.payment_instructions.trim() : ''

    if (
      yearly === undefined ||
      monthly === undefined ||
      typeof trialDays !== 'number' || !Number.isInteger(trialDays) || trialDays < 0 || trialDays > 90 ||
      extra === undefined ||
      !/^[A-Z]{3}$/.test(currency) ||
      (phone && !/^\d{6,15}$/.test(phone)) ||
      instructions.length > 1000
    ) {
      return NextResponse.json({ error: t('platform.invalidSettings') }, { status: 400 })
    }

    const settings: Omit<
      PlatformSettings,
      'ai_included_credits' | 'agent_topups' | 'ai_trial_credits' | 'ai_topup_credits' | 'ai_topup_price'
    > = {
      currency,
      yearly_price: yearly,
      monthly_price: monthly,
      trial_days: trialDays,
      extra_number_price: extra,
      contact_whatsapp: phone || null,
      payment_instructions: instructions || null,
    }
    const { error } = await supabaseAdmin()
      .from('platform_settings')
      .upsert({ id: true, ...settings, updated_at: new Date().toISOString() })
    if (error) {
      console.error('[platform/settings] save failed:', error)
      return NextResponse.json({ error: t('platform.saveFailed') }, { status: 500 })
    }
    return NextResponse.json(settings)
  } catch (error) {
    return toErrorResponse(error)
  }
}
