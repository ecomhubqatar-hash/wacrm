import { NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import {
  listPagesForToken,
  subscribePageToApp,
  MetaSocialError,
} from '@/lib/social/meta-social-api'

// Settings → Facebook & Instagram.
//   GET              connected Pages / Instagram accounts + webhook details
//   POST list_pages  which Pages a pasted token can manage
//   POST connect     connect one Page (and its Instagram account)
//   DELETE ?id=      disconnect one channel

const PUBLIC_COLUMNS = 'id, platform, external_id, page_id, name, username, created_at'

function webhookUrl(request: Request): string {
  const base =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') || new URL(request.url).origin
  return `${base}/api/social/webhook`
}

async function accountVerifyToken(accountId: string): Promise<string | null> {
  const { data } = await supabaseAdmin()
    .from('social_channels')
    .select('verify_token')
    .eq('account_id', accountId)
    .not('verify_token', 'is', null)
    .limit(1)
  const enc = (data as { verify_token: string }[] | null)?.[0]?.verify_token
  if (!enc) return null
  try {
    return decrypt(enc)
  } catch {
    return null
  }
}

function metaError(err: unknown) {
  const message =
    err instanceof MetaSocialError || err instanceof Error ? err.message : 'Meta request failed'
  return NextResponse.json({ error: message }, { status: 400 })
}

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { data, error } = await supabase
      .from('social_channels')
      .select(PUBLIC_COLUMNS)
      .eq('account_id', accountId)
      .order('created_at', { ascending: true })
    if (error) {
      // Most likely the database update (migration 062) has not been run.
      return NextResponse.json({
        channels: [],
        needsMigration: true,
        webhookUrl: webhookUrl(request),
        verifyToken: null,
      })
    }
    return NextResponse.json({
      channels: data ?? [],
      needsMigration: false,
      webhookUrl: webhookUrl(request),
      verifyToken: await accountVerifyToken(accountId),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`social-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => ({}))
    const token = typeof body.access_token === 'string' ? body.access_token.trim() : ''
    if (!token) {
      return NextResponse.json({ error: 'Paste an access token first.' }, { status: 400 })
    }

    let pages
    try {
      pages = await listPagesForToken(token)
    } catch (err) {
      return metaError(err)
    }

    if (body.action === 'list_pages') {
      // Page tokens never leave the server.
      return NextResponse.json({
        pages: pages.map((p) => ({
          pageId: p.pageId,
          pageName: p.pageName,
          instagram: p.instagram,
        })),
      })
    }

    if (body.action !== 'connect') {
      return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }

    const page = pages.find((p) => p.pageId === body.page_id)
    if (!page) {
      return NextResponse.json(
        { error: 'That Page is not available with this token.' },
        { status: 400 },
      )
    }
    const includeInstagram = body.include_instagram !== false && !!page.instagram

    try {
      await subscribePageToApp(page.pageId, page.pageAccessToken)
    } catch (err) {
      return metaError(err)
    }

    const db = supabaseAdmin()
    const targets = [
      {
        platform: 'messenger' as const,
        external_id: page.pageId,
        name: page.pageName,
        username: null as string | null,
      },
      ...(includeInstagram && page.instagram
        ? [
            {
              platform: 'instagram' as const,
              external_id: page.instagram.id,
              name: page.instagram.name || page.instagram.username || page.pageName,
              username: page.instagram.username,
            },
          ]
        : []),
    ]

    // A Page can belong to only one workspace.
    for (const t of targets) {
      const { data: owner } = await db
        .from('social_channels')
        .select('account_id')
        .eq('platform', t.platform)
        .eq('external_id', t.external_id)
        .maybeSingle()
      const ownerAccount = (owner as { account_id: string } | null)?.account_id
      if (ownerAccount && ownerAccount !== accountId) {
        return NextResponse.json(
          { error: `${t.name} is already connected to another workspace.` },
          { status: 409 },
        )
      }
    }

    const verifyToken =
      (await accountVerifyToken(accountId)) ?? randomBytes(16).toString('hex')
    const encToken = encrypt(page.pageAccessToken)
    const encVerify = encrypt(verifyToken)

    for (const t of targets) {
      const { error } = await db.from('social_channels').upsert(
        {
          account_id: accountId,
          user_id: userId,
          platform: t.platform,
          external_id: t.external_id,
          page_id: page.pageId,
          name: t.name,
          username: t.username,
          access_token: encToken,
          verify_token: encVerify,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'platform,external_id' },
      )
      if (error) {
        console.error('[social] save channel failed:', error.message)
        return NextResponse.json(
          { error: `Could not save ${t.name}: ${error.message}` },
          { status: 500 },
        )
      }
    }

    return NextResponse.json({ ok: true, connected: targets.map((t) => t.platform) })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
    const { error } = await supabase
      .from('social_channels')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
