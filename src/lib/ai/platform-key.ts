import { decrypt } from '@/lib/whatsapp/encryption'
import { supabaseAdmin } from './admin-client'
import type { AiConfig } from './types'

type PlatformAi = Pick<AiConfig, 'provider' | 'model' | 'baseUrl' | 'apiKey'>

/** The platform owner's own workspace, which holds the shared AI key. */
export async function platformAccountId(): Promise<string | null> {
  const db = supabaseAdmin()
  const { data: admins, error: adminError } = await db
    .from('platform_admins')
    .select('user_id')
    .order('created_at', { ascending: true })
    .limit(1)
  if (adminError) throw adminError
  const adminId = admins?.[0]?.user_id
  if (!adminId) return null

  const { data: owner, error: ownerError } = await db
    .from('profiles')
    .select('account_id')
    .eq('user_id', adminId)
    .maybeSingle()
  if (ownerError) throw ownerError
  return owner?.account_id ?? null
}

/**
 * The AI provider and key that every client runs on, set on the Clients
 * page. Server only: never return any of it to a client. Null when the
 * owner hasn't connected a key.
 */
export async function loadPlatformAi(): Promise<PlatformAi | null> {
  const accountId = await platformAccountId()
  if (!accountId) return null

  const { data, error } = await supabaseAdmin()
    .from('ai_configs')
    .select('provider, model, base_url, api_key')
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) throw error
  if (!data?.api_key) return null
  return {
    provider: data.provider as AiConfig['provider'],
    model: data.model,
    baseUrl: data.base_url,
    apiKey: decrypt(data.api_key),
  }
}
