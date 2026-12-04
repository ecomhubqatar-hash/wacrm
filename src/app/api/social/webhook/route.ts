import { NextResponse, after } from 'next/server'

import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  verifyMetaWebhookSignature,
  verifyTokenMatches,
} from '@/lib/whatsapp/webhook-signature'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { parseSocialWebhook, type RawSocialWebhook } from '@/lib/social/webhook-parse'
import { processSocialInbound } from '@/lib/social/inbound'

// Facebook Page (Messenger) and Instagram webhooks. Configure both
// objects in the Meta app's Webhooks settings with this URL.

export const maxDuration = 60

/**
 * Meta's "Verify and save" handshake. Accepts the verify token shown
 * under Settings → Facebook & Instagram, or the WhatsApp one, so an
 * account can reuse the token it already set up.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('hub.mode')
  const challenge = searchParams.get('hub.challenge')
  const verifyToken = searchParams.get('hub.verify_token')
  if (mode !== 'subscribe' || !challenge || !verifyToken) {
    return NextResponse.json({ error: 'Missing verification parameters' }, { status: 400 })
  }

  const db = supabaseAdmin()
  const [social, whatsapp] = await Promise.all([
    db.from('social_channels').select('verify_token'),
    db.from('whatsapp_config').select('verify_token'),
  ])
  const stored = [
    ...((social.data as { verify_token: string | null }[] | null) ?? []),
    ...((whatsapp.data as { verify_token: string | null }[] | null) ?? []),
  ]
  for (const row of stored) {
    if (!row.verify_token) continue
    try {
      if (verifyTokenMatches(decrypt(row.verify_token), verifyToken)) {
        return new Response(challenge, {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        })
      }
    } catch {
      // unreadable row: keep checking
    }
  }
  return NextResponse.json({ error: 'Verification token mismatch' }, { status: 403 })
}

export async function POST(request: Request) {
  const rawBody = await readCappedBody(request)
  if (rawBody === null) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 })
  }
  if (!verifyMetaWebhookSignature(rawBody, request.headers.get('x-hub-signature-256'))) {
    console.warn('[social webhook] rejected request with invalid signature')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let body: RawSocialWebhook
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const messages = parseSocialWebhook(body)
  if (messages.length > 0) {
    // Ack Meta fast; `after()` keeps the function alive until the work
    // finishes (see the WhatsApp webhook for why a floating promise is
    // not enough on Vercel).
    after(async () => {
      const db = supabaseAdmin()
      for (const m of messages) {
        await processSocialInbound(db, m)
      }
    })
  }

  return NextResponse.json({ status: 'received' }, { status: 200 })
}
