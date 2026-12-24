import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { isNumericMetaId } from '@/lib/whatsapp/waba-pairing'
import {
  embeddedSignupPublicConfig,
  exchangeSignupCode,
  requestSmbAppData,
} from '@/lib/whatsapp/embedded-signup'
import { POST as saveWhatsAppConfig } from '../config/route'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET: the public ids the settings page needs to open Meta's popup.
 */
export async function GET() {
  try {
    await requireRole('admin')
    const cfg = embeddedSignupPublicConfig()
    if (!cfg) {
      return NextResponse.json({ error: t('embeddedSignup.notConfigured') }, { status: 503 })
    }
    return NextResponse.json(cfg)
  } catch (error) {
    return toErrorResponse(error)
  }
}

/**
 * POST { code, waba_id, phone_number_id, label?, mode?, pin? }
 *
 * mode 'api' connects a number that lives only on the API: it is
 * registered with the 6-digit `pin` the client chose. The default,
 * 'business_app', is coexistence:
 *
 * Finishes "Connect existing WhatsApp Business number": swaps Meta's
 * one-time code for a token, saves the number through the same path as
 * a hand-added number (ownership checks, WABA check, webhook
 * subscription), then asks Meta to send the phone app's contacts and
 * chat history. A coexistence number is already live on WhatsApp, so it
 * is never re-registered (that would cut off the phone app).
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const code = typeof body.code === 'string' ? body.code : ''
    const wabaId = typeof body.waba_id === 'string' ? body.waba_id : ''
    const phoneNumberId = typeof body.phone_number_id === 'string' ? body.phone_number_id : ''
    const label = typeof body.label === 'string' ? body.label : undefined

    const apiOnly = body.mode === 'api'
    const pin = typeof body.pin === 'string' ? body.pin : ''

    if (apiOnly && !/^\d{6}$/.test(pin)) {
      return NextResponse.json({ error: t('whatsappConfig.pinDigits') }, { status: 400 })
    }

    // The main number must be API; phone app numbers can only be extras.
    if (!apiOnly) {
      const { data: apiNumbers, error: apiError } = await supabase
        .from('whatsapp_config')
        .select('id')
        .eq('account_id', accountId)
        .eq('connection_type', 'api')
        .limit(1)
      if (!apiError && apiNumbers.length === 0) {
        return NextResponse.json({ error: t('embeddedSignup.apiNumberFirst') }, { status: 403 })
      }
    }

    if (!code || !isNumericMetaId(wabaId) || !isNumericMetaId(phoneNumberId)) {
      return NextResponse.json({ error: t('embeddedSignup.missingData') }, { status: 400 })
    }

    let accessToken: string
    try {
      accessToken = await exchangeSignupCode(code)
    } catch (err) {
      console.error('[embedded-signup] code exchange failed:', err)
      return NextResponse.json({ error: t('embeddedSignup.exchangeFailed') }, { status: 502 })
    }

    // Reuse the normal save. Without a PIN, registration is skipped.
    const saveResponse = await saveWhatsAppConfig(
      new Request(request.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number_id: phoneNumberId,
          waba_id: wabaId,
          access_token: accessToken,
          new_number: true,
          ...(apiOnly ? { pin } : {}),
          ...(label !== undefined ? { label } : {}),
        }),
      })
    )
    if (!saveResponse.ok) return saveResponse
    const saved = (await saveResponse.json()) as Record<string, unknown>
    if (apiOnly) return NextResponse.json(saved)

    const { error: typeError } = await supabase
      .from('whatsapp_config')
      .update({ connection_type: 'business_app' })
      .eq('account_id', accountId)
      .eq('phone_number_id', phoneNumberId)
    if (typeError) console.error('[embedded-signup] could not save type:', typeError)

    // The number is already registered (it is live in the phone app), so
    // record that instead of leaving the "not registered" banner up.
    const { error: markError } = await supabase
      .from('whatsapp_config')
      .update({ registered_at: new Date().toISOString(), status: 'connected' })
      .eq('account_id', accountId)
      .eq('phone_number_id', phoneNumberId)
    if (markError) console.error('[embedded-signup] could not mark registered:', markError)

    // Contacts first, then history, as Meta's guide orders them. A
    // failure here doesn't undo the connection: messages still flow.
    const sync: Record<string, string | null> = {}
    for (const syncType of ['smb_app_state_sync', 'history'] as const) {
      try {
        sync[syncType] = await requestSmbAppData({ phoneNumberId, accessToken, syncType })
      } catch (err) {
        console.error(`[embedded-signup] ${syncType} request failed:`, err)
        sync[syncType] = null
      }
    }

    return NextResponse.json({
      ...saved,
      registered: true,
      registration_skipped: false,
      coexistence: true,
      sync_requested: {
        contacts: sync.smb_app_state_sync !== null,
        history: sync.history !== null,
      },
    })
  } catch (error) {
    return toErrorResponse(error)
  }
}
