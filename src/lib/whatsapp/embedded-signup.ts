/**
 * Server helpers for Meta's WhatsApp Embedded Signup, used to connect a
 * number that is already on the WhatsApp Business app ("coexistence").
 * The business keeps using the phone app, and the CRM gets the same
 * number through the Cloud API, plus its contacts and chat history.
 *
 * Flow: the settings page opens Meta's popup (FB.login with our
 * configuration id), Meta hands the page a one-time `code` plus the
 * WABA id and phone number id, and the page posts them to
 * /api/whatsapp/embedded-signup, which uses these helpers.
 */

// The coexistence endpoints (smb_app_data) are newer than the version
// the rest of the Meta client pins, so they get their own.
const GRAPH = 'https://graph.facebook.com/v23.0'

/**
 * This fork's own Meta app and Embedded Signup configuration. Both are
 * public values (they are sent to the browser anyway); the env vars
 * override them for any other deployment.
 */
const DEFAULT_APP_ID = '2756870298116801'
const DEFAULT_CONFIG_ID = '2293435904564537'

export function embeddedSignupPublicConfig(): { appId: string; configId: string } | null {
  const appId = process.env.META_APP_ID || DEFAULT_APP_ID
  const configId = process.env.META_EMBEDDED_SIGNUP_CONFIG_ID || DEFAULT_CONFIG_ID
  if (!appId || !configId) return null
  return { appId, configId }
}

async function metaError(response: Response, fallback: string): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: { message?: string } }
    if (body?.error?.message) return new Error(body.error.message)
  } catch {
    // fall through
  }
  return new Error(fallback)
}

/** Swap the popup's one-time code for the business's access token. */
export async function exchangeSignupCode(code: string): Promise<string> {
  const cfg = embeddedSignupPublicConfig()
  const secret = process.env.META_APP_SECRET
  if (!cfg || !secret) throw new Error('META_APP_SECRET is not set')

  const url = new URL(`${GRAPH}/oauth/access_token`)
  url.searchParams.set('client_id', cfg.appId)
  url.searchParams.set('client_secret', secret)
  url.searchParams.set('code', code)

  const response = await fetch(url, { method: 'GET' })
  if (!response.ok) throw await metaError(response, `Token exchange failed: ${response.status}`)
  const body = (await response.json()) as { access_token?: string }
  if (!body.access_token) throw new Error('Meta returned no access token')
  return body.access_token
}

/**
 * The phone number to connect, for when Meta's popup reported only the
 * WABA (it may, for WhatsApp Business app numbers). Null when there is no
 * single obvious one among the numbers not in `exclude`.
 */
export async function findSignupPhoneNumber(args: {
  wabaId: string
  accessToken: string
  businessApp: boolean
  exclude: string[]
}): Promise<string | null> {
  const url = new URL(`${GRAPH}/${args.wabaId}/phone_numbers`)
  url.searchParams.set('fields', args.businessApp ? 'id,is_on_biz_app' : 'id')
  url.searchParams.set('limit', '100')
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${args.accessToken}` },
  })
  if (!response.ok) throw await metaError(response, `phone_numbers failed: ${response.status}`)
  const body = (await response.json()) as { data?: { id: string; is_on_biz_app?: boolean }[] }
  const candidates = (body.data ?? []).filter(
    (n) => !args.exclude.includes(n.id) && (!args.businessApp || n.is_on_biz_app !== false),
  )
  return candidates.length === 1 ? candidates[0].id : null
}

export type SmbSyncType = 'smb_app_state_sync' | 'history'

/**
 * Ask Meta to send the phone app's contacts (`smb_app_state_sync`) or
 * its last six months of chats (`history`) to our webhook. Must be
 * called within 24 hours of onboarding, once per type. Returns Meta's
 * request id.
 */
export async function requestSmbAppData(args: {
  phoneNumberId: string
  accessToken: string
  syncType: SmbSyncType
}): Promise<string | null> {
  const response = await fetch(`${GRAPH}/${args.phoneNumberId}/smb_app_data`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${args.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: args.syncType }),
  })
  if (!response.ok) throw await metaError(response, `smb_app_data failed: ${response.status}`)
  const body = (await response.json()) as { request_id?: string }
  return body.request_id ?? null
}
