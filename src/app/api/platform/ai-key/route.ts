import { NextResponse } from 'next/server'

import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults'
import { platformAccountId } from '@/lib/ai/platform-key'
import { AiError } from '@/lib/ai/types'
import { validateAiCredentials } from '@/lib/ai/validate'
import { toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getT } from '@/lib/i18n/translate'
import { requirePlatformAdmin } from '@/lib/platform/admin'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { encrypt } from '@/lib/whatsapp/encryption'

const t = getT('Api')

// The one Claude key that the owner's own workspace and every client run
// on. It is kept in the owner's ai_configs row, and only the people who
// run this install can set it. The key itself is never returned.

async function requireOwnerAccount(): Promise<{ adminId: string; accountId: string }> {
  const adminId = await requirePlatformAdmin()
  const accountId = await platformAccountId()
  if (!accountId) throw new Error('the platform owner has no workspace')
  return { adminId, accountId }
}

function saveFailed(error: unknown) {
  console.error('[platform/ai-key] save failed:', error)
  return NextResponse.json({ error: t('platform.saveFailed') }, { status: 500 })
}

/** GET: whether a key is saved. */
export async function GET() {
  try {
    const { accountId } = await requireOwnerAccount()
    const { data, error } = await supabaseAdmin()
      .from('ai_configs')
      .select('api_key')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) {
      console.error('[platform/ai-key] load failed:', error)
      return NextResponse.json({ error: t('platform.loadFailed') }, { status: 500 })
    }
    return NextResponse.json({ connected: !!data?.api_key })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/** PUT { api_key }: tries the key with Claude, then saves it encrypted. */
export async function PUT(request: Request) {
  try {
    const { adminId, accountId } = await requireOwnerAccount()
    const limit = checkRateLimit(`ai-key:${adminId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as { api_key?: unknown } | null
    const apiKey = typeof body?.api_key === 'string' ? body.api_key.trim() : ''
    if (!apiKey) return NextResponse.json({ error: t('platform.keyRequired') }, { status: 400 })

    const db = supabaseAdmin()
    const { data: existing, error } = await db
      .from('ai_configs')
      .select('provider, model')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) return saveFailed(error)
    const model =
      existing?.provider === 'anthropic' ? existing.model : AI_PROVIDER_DEFAULT_MODEL.anthropic

    try {
      await validateAiCredentials({
        provider: 'anthropic',
        model,
        apiKey,
        baseUrl: null,
        systemPrompt: null,
        isActive: true,
        autoReplyEnabled: false,
        autoReplyMaxPerConversation: 1,
        handoffAgentId: null,
        embeddingsApiKey: null,
      })
    } catch (err) {
      if (!(err instanceof AiError)) console.error('[platform/ai-key] check failed:', err)
      const error = err instanceof AiError ? err.message : t('platform.keyCheckFailed')
      return NextResponse.json({ error }, { status: 400 })
    }

    const key = { provider: 'anthropic', model, base_url: null, api_key: encrypt(apiKey) }
    // A new row starts with the owner's own AI agent switched off.
    const { error: writeError } = existing
      ? await db.from('ai_configs').update(key).eq('account_id', accountId)
      : await db.from('ai_configs').insert({ account_id: accountId, created_by: adminId, ...key })
    if (writeError) return saveFailed(writeError)
    return NextResponse.json({ connected: true })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/** DELETE: forgets the key. AI stops for the owner and every client. */
export async function DELETE() {
  try {
    const { accountId } = await requireOwnerAccount()
    const { error } = await supabaseAdmin()
      .from('ai_configs')
      .update({ api_key: null })
      .eq('account_id', accountId)
    if (error) return saveFailed(error)
    return NextResponse.json({ connected: false })
  } catch (error) {
    return toErrorResponse(error)
  }
}
