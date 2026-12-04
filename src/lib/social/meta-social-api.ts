// ============================================================
// Graph API calls for Facebook Messenger and Instagram Direct.
//
// Both platforms are reached through a Facebook Page access token
// ("Instagram API with Facebook Login"): Messenger customers by their
// page-scoped id (PSID), Instagram customers by their Instagram-scoped
// id (IGSID), and both through the Page's `/messages` edge.
// ============================================================

import type { SocialPlatform } from './types'

const META_API_VERSION = 'v21.0'
const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`

/** Error carrying Meta's own message and code, so the UI can show it. */
export class MetaSocialError extends Error {
  readonly code?: number
  readonly subcode?: number
  constructor(message: string, code?: number, subcode?: number) {
    super(message)
    this.name = 'MetaSocialError'
    this.code = code
    this.subcode = subcode
  }
}

type FetchLike = typeof fetch

async function graph<T>(
  path: string,
  accessToken: string,
  init?: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; query?: Record<string, string> },
  fetchImpl: FetchLike = fetch,
): Promise<T> {
  const url = new URL(`${META_API_BASE}/${path.replace(/^\//, '')}`)
  for (const [k, v] of Object.entries(init?.query ?? {})) url.searchParams.set(k, v)
  const res = await fetchImpl(url.toString(), {
    method: init?.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || json?.error) {
    const err = json?.error ?? {}
    throw new MetaSocialError(
      err.error_user_msg || err.message || `Meta API error (HTTP ${res.status})`,
      typeof err.code === 'number' ? err.code : undefined,
      typeof err.error_subcode === 'number' ? err.error_subcode : undefined,
    )
  }
  return json as T
}

export interface PageCandidate {
  pageId: string
  pageName: string
  pageAccessToken: string
  instagram: { id: string; username: string | null; name: string | null } | null
}

interface RawPage {
  id: string
  name?: string
  access_token?: string
  instagram_business_account?: { id: string; username?: string; name?: string }
}

const PAGE_FIELDS =
  'id,name,access_token,instagram_business_account{id,username,name}'

function toCandidate(p: RawPage, fallbackToken: string): PageCandidate {
  return {
    pageId: p.id,
    pageName: p.name ?? p.id,
    pageAccessToken: p.access_token || fallbackToken,
    instagram: p.instagram_business_account
      ? {
          id: p.instagram_business_account.id,
          username: p.instagram_business_account.username ?? null,
          name: p.instagram_business_account.name ?? null,
        }
      : null,
  }
}

/**
 * List the Facebook Pages a token can manage, each with its Page token
 * and linked Instagram account.
 *
 * Accepts either a user / system-user token (lists `/me/accounts`) or a
 * Page token directly (then `/me` *is* the Page).
 */
export async function listPagesForToken(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<PageCandidate[]> {
  let accountsError: unknown = null
  try {
    const res = await graph<{ data?: RawPage[] }>(
      'me/accounts',
      accessToken,
      { query: { fields: PAGE_FIELDS, limit: '100' } },
      fetchImpl,
    )
    const pages = (res.data ?? []).map((p) => toCandidate(p, accessToken))
    if (pages.length > 0) return pages
  } catch (err) {
    accountsError = err
  }

  // A Page token: /me is the Page itself.
  try {
    const me = await graph<RawPage & { category?: string }>(
      'me',
      accessToken,
      { query: { fields: 'id,name,category,instagram_business_account{id,username,name}' } },
      fetchImpl,
    )
    // Only a Page has a category; a person / system user does not.
    if (me?.id && me.category) return [toCandidate(me, accessToken)]
  } catch (err) {
    if (!accountsError) accountsError = err
  }

  if (accountsError) throw accountsError
  return []
}

/**
 * Subscribe the app to a Page's messaging events, so Meta starts sending
 * its Messenger (and linked Instagram) messages to our webhook.
 */
export async function subscribePageToApp(
  pageId: string,
  pageAccessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  await graph(
    `${pageId}/subscribed_apps`,
    pageAccessToken,
    {
      method: 'POST',
      query: { subscribed_fields: 'messages,messaging_postbacks' },
    },
    fetchImpl,
  )
}

export type SocialAttachmentKind = 'image' | 'video' | 'audio' | 'file'

export interface SocialSendArgs {
  platform: SocialPlatform
  pageId: string
  pageAccessToken: string
  recipientId: string
  text?: string
  attachment?: { kind: SocialAttachmentKind; url: string }
}

/** Send one message. Returns Meta's message id (`mid`). */
export async function sendSocialMessage(
  args: SocialSendArgs,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const message = args.attachment
    ? {
        attachment: {
          type: args.attachment.kind,
          payload: { url: args.attachment.url, is_reusable: false },
        },
      }
    : { text: args.text ?? '' }

  const body: Record<string, unknown> = {
    recipient: { id: args.recipientId },
    message,
  }
  // Messenger wants the messaging type; Instagram ignores it.
  if (args.platform === 'messenger') body.messaging_type = 'RESPONSE'

  const res = await graph<{ message_id?: string }>(
    `${args.pageId}/messages`,
    args.pageAccessToken,
    { method: 'POST', body },
    fetchImpl,
  )
  return res.message_id ?? ''
}

export interface SocialProfile {
  name: string | null
  username: string | null
  avatarUrl: string | null
}

/**
 * Best-effort name / picture of the customer. Returns nulls (never
 * throws) when Meta withholds the profile, which it does until the app
 * has advanced access.
 */
export async function getSocialProfile(
  platform: SocialPlatform,
  userId: string,
  pageAccessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<SocialProfile> {
  try {
    if (platform === 'messenger') {
      const p = await graph<{ first_name?: string; last_name?: string; name?: string; profile_pic?: string }>(
        userId,
        pageAccessToken,
        { query: { fields: 'first_name,last_name,profile_pic' } },
        fetchImpl,
      )
      const name = [p.first_name, p.last_name].filter(Boolean).join(' ') || p.name || null
      return { name, username: null, avatarUrl: p.profile_pic ?? null }
    }
    const p = await graph<{ name?: string; username?: string; profile_pic?: string }>(
      userId,
      pageAccessToken,
      { query: { fields: 'name,username,profile_pic' } },
      fetchImpl,
    )
    return {
      name: p.name || (p.username ? `@${p.username}` : null),
      username: p.username ?? null,
      avatarUrl: p.profile_pic ?? null,
    }
  } catch (err) {
    console.warn(
      `[social] could not load ${platform} profile for ${userId}:`,
      err instanceof Error ? err.message : err,
    )
    return { name: null, username: null, avatarUrl: null }
  }
}
