// Live details for Settings → Manage channels: number status, quality,
// messaging limit and the WhatsApp business profile.
//
// Every call is best-effort and bounded: one slow or broken number must
// never stop the whole list from loading.

const META_API_BASE = 'https://graph.facebook.com/v21.0'
const TIMEOUT_MS = 8_000

export class ChannelMetaError extends Error {}

async function graph<T>(
  path: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${META_API_BASE}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const json = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string; error_data?: { details?: string } } })
    | null
  if (!res.ok || !json || json.error) {
    const msg =
      json?.error?.error_data?.details || json?.error?.message || `Meta request failed (${res.status})`
    throw new ChannelMetaError(msg)
  }
  return json
}

export interface WhatsAppNumberDetails {
  display_phone_number: string | null
  verified_name: string | null
  quality_rating: string | null
  name_status: string | null
  status: string | null
  messaging_limit: string | null
}

/** Status, quality and limit for one number. Never throws: errors come back as `error`. */
export async function getWhatsAppNumberDetails(
  phoneNumberId: string,
  accessToken: string,
): Promise<{ details: WhatsAppNumberDetails | null; error: string | null }> {
  try {
    const base = await graph<{
      display_phone_number?: string
      verified_name?: string
      quality_rating?: string
    }>(`${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`, accessToken)
    // Optional fields, asked for separately so an unknown field on an
    // older API version can't break the basic answer above.
    const [extra, limit] = await Promise.all([
      graph<{ name_status?: string; status?: string }>(
        `${phoneNumberId}?fields=name_status,status`,
        accessToken,
      ).catch(() => null),
      graph<{ whatsapp_business_manager_messaging_limit?: string }>(
        `${phoneNumberId}?fields=whatsapp_business_manager_messaging_limit`,
        accessToken,
      ).catch(() => null),
    ])
    return {
      details: {
        display_phone_number: base.display_phone_number ?? null,
        verified_name: base.verified_name ?? null,
        quality_rating: base.quality_rating ?? null,
        name_status: extra?.name_status ?? null,
        status: extra?.status ?? null,
        messaging_limit: limit?.whatsapp_business_manager_messaging_limit ?? null,
      },
      error: null,
    }
  } catch (err) {
    return { details: null, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Does this Page / Instagram token still work? */
export async function checkSocialChannel(
  externalId: string,
  accessToken: string,
): Promise<string | null> {
  try {
    await graph<{ id: string }>(`${externalId}?fields=id`, accessToken)
    return null
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

// ------------------------------------------------------------
// WhatsApp business profile
// ------------------------------------------------------------

export const BUSINESS_VERTICALS = [
  'OTHER',
  'APPAREL',
  'AUTO',
  'BEAUTY',
  'EDU',
  'ENTERTAIN',
  'EVENT_PLAN',
  'FINANCE',
  'GROCERY',
  'GOVT',
  'HEALTH',
  'HOTEL',
  'NONPROFIT',
  'PROF_SERVICES',
  'RESTAURANT',
  'RETAIL',
  'TRAVEL',
] as const

export const PROFILE_LIMITS = {
  about: 139,
  description: 512,
  address: 256,
  email: 128,
  website: 256,
  websites: 2,
} as const

export interface BusinessProfile {
  about: string
  description: string
  address: string
  email: string
  websites: string[]
  vertical: string
  profile_picture_url: string | null
}

export async function getBusinessProfile(
  phoneNumberId: string,
  accessToken: string,
): Promise<BusinessProfile> {
  const json = await graph<{ data?: Array<Partial<BusinessProfile>> }>(
    `${phoneNumberId}/whatsapp_business_profile?fields=about,address,description,email,profile_picture_url,websites,vertical`,
    accessToken,
  )
  const p = json.data?.[0] ?? {}
  return {
    about: p.about ?? '',
    description: p.description ?? '',
    address: p.address ?? '',
    email: p.email ?? '',
    websites: Array.isArray(p.websites) ? p.websites : [],
    vertical: p.vertical ?? '',
    profile_picture_url: p.profile_picture_url ?? null,
  }
}

export type BusinessProfileUpdate = Partial<
  Pick<BusinessProfile, 'about' | 'description' | 'address' | 'email' | 'websites' | 'vertical'>
> & { profile_picture_handle?: string }

/** Validate + trim an untrusted update. Returns an error key or the clean patch. */
export function cleanProfileUpdate(
  raw: Record<string, unknown>,
): { ok: true; patch: BusinessProfileUpdate } | { ok: false; error: string } {
  const patch: BusinessProfileUpdate = {}
  const text = (k: 'about' | 'description' | 'address' | 'email') => {
    if (typeof raw[k] !== 'string') return null
    const v = (raw[k] as string).trim()
    if (v.length > PROFILE_LIMITS[k]) return `${k}TooLong`
    patch[k] = v
    return null
  }
  for (const k of ['about', 'description', 'address', 'email'] as const) {
    const e = text(k)
    if (e) return { ok: false, error: e }
  }
  if (patch.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email)) {
    return { ok: false, error: 'emailInvalid' }
  }
  if (Array.isArray(raw.websites)) {
    const sites = (raw.websites as unknown[])
      .filter((s): s is string => typeof s === 'string')
      .map((s) => s.trim())
      .filter(Boolean)
    if (sites.length > PROFILE_LIMITS.websites) return { ok: false, error: 'tooManyWebsites' }
    if (sites.some((s) => !/^https?:\/\/\S+$/i.test(s) || s.length > PROFILE_LIMITS.website)) {
      return { ok: false, error: 'websiteInvalid' }
    }
    patch.websites = sites
  }
  if (typeof raw.vertical === 'string' && raw.vertical) {
    if (!(BUSINESS_VERTICALS as readonly string[]).includes(raw.vertical)) {
      return { ok: false, error: 'verticalInvalid' }
    }
    patch.vertical = raw.vertical
  }
  return { ok: true, patch }
}

export async function updateBusinessProfile(
  phoneNumberId: string,
  accessToken: string,
  patch: BusinessProfileUpdate,
): Promise<void> {
  await graph<{ success?: boolean }>(`${phoneNumberId}/whatsapp_business_profile`, accessToken, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...patch }),
  })
}
