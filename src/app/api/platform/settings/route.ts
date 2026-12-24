import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { requirePlatformAdmin } from '@/lib/platform/admin'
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

/** undefined = not a valid price; null = no price set. */
function parsePrice(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e9
    ? Math.round(value * 100) / 100
    : undefined
}

/** PUT: replaces all of them. */
export async function PUT(request: Request) {
  try {
    await requirePlatformAdmin()
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>

    const yearly = parsePrice(body.yearly_price)
    const extra = parsePrice(body.extra_number_price)
    const ai = parsePrice(body.ai_addon_price)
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
      extra === undefined ||
      ai === undefined ||
      !/^[A-Z]{3}$/.test(currency) ||
      (phone && !/^\d{6,15}$/.test(phone)) ||
      instructions.length > 1000
    ) {
      return NextResponse.json({ error: t('platform.invalidSettings') }, { status: 400 })
    }

    const settings: PlatformSettings = {
      currency,
      yearly_price: yearly,
      extra_number_price: extra,
      ai_addon_price: ai,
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
