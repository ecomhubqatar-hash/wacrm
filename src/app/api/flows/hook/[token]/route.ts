import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { startFlowForKnownContact } from '@/lib/flows/events'
import { readHookBody } from '@/lib/flows/inbound-hook'
import type { FlowRow, WebhookTriggerConfig } from '@/lib/flows/types'
import { WEBHOOK_TOKEN_RE } from '@/lib/flows/webhook-token'
import { isWorkspaceOpen } from '@/lib/platform/plan'
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { SendMessageError } from '@/lib/whatsapp/send-message'

export const maxDuration = 60

const MAX_BODY_BYTES = 64 * 1024

/**
 * POST /api/flows/hook/<token> — another system starts a bot.
 *
 * Public: the long random token in the address is the key, and it opens
 * exactly one bot. The body is JSON or a plain form with at least the
 * customer's phone number; everything in it is available in the bot as
 * {{vars.x}}.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  const byIp = checkRateLimit(`flow-hook-ip:${getClientIp(request)}`, { limit: 240, windowMs: 60_000 })
  if (!byIp.success) return rateLimitResponse(byIp)
  if (!WEBHOOK_TOKEN_RE.test(token)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const byToken = checkRateLimit(`flow-hook:${token}`, { limit: 120, windowMs: 60_000 })
  if (!byToken.success) return rateLimitResponse(byToken)

  const db = supabaseAdmin()
  const { data, error } = await db
    .from('flows')
    .select('*')
    .eq('trigger_type', 'webhook')
    .filter('trigger_config->>webhook_token', 'eq', token)
    .order('created_at', { ascending: true })
    .limit(1)
  if (error) {
    console.error('[flow-hook] flow lookup failed:', error.message)
    return NextResponse.json({ error: 'Try again' }, { status: 500 })
  }
  const flow = (data as FlowRow[] | null)?.[0]
  if (!flow) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (flow.status !== 'active' || !(await isWorkspaceOpen(db, flow.account_id))) {
    return NextResponse.json({ error: 'This bot is switched off' }, { status: 409 })
  }

  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Too much data' }, { status: 413 })
  }
  let body: unknown
  try {
    body = (request.headers.get('content-type') ?? '').includes('application/x-www-form-urlencoded')
      ? Object.fromEntries(new URLSearchParams(text))
      : JSON.parse(text)
  } catch {
    return NextResponse.json({ error: 'The body must be JSON' }, { status: 400 })
  }

  const cfg = flow.trigger_config as unknown as WebhookTriggerConfig
  const { phone, name, vars } = readHookBody(body, cfg)
  if (!phone) {
    return NextResponse.json(
      { error: `No valid phone number in "${cfg.phone_path?.trim() || 'phone'}"` },
      { status: 400 },
    )
  }

  try {
    const contact = await resolveConversationByPhone(db, flow.account_id, phone, name)
    const channelIds = (flow.trigger_config as { channel_ids?: string[] }).channel_ids ?? []
    if (contact.conversationCreated && channelIds.length > 0) {
      await db
        .from('conversations')
        .update({ whatsapp_config_id: channelIds[0] })
        .eq('id', contact.conversationId)
        .eq('account_id', flow.account_id)
    }
    const result = await startFlowForKnownContact(db, flow, {
      contactId: contact.contactId,
      conversationId: contact.conversationId,
      vars,
      source: { webhook: true },
    })
    const started = result.consumed && result.outcome !== 'duplicate_inbound_ignored'
    return NextResponse.json(
      started ? { started: true } : { started: false, reason: 'The customer is already in a bot' },
    )
  } catch (err) {
    if (err instanceof SendMessageError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('[flow-hook] failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Try again' }, { status: 500 })
  }
}
