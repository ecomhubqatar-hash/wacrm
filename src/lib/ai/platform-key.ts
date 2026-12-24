import { decrypt } from '@/lib/whatsapp/encryption'
import { supabaseAdmin } from './admin-client'
import type { AiConfig } from './types'

type PlatformAi = Pick<AiConfig, 'provider' | 'model' | 'baseUrl' | 'apiKey'>

/**
 * The AI provider and key of the platform owner's own workspace, which
 * clients on an AI pack run on. Server only: never return any of it to a
 * client. Null when the owner hasn't set up AI.
 */
export async function loadPlatformAi(): Promise<PlatformAi | null> {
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
  if (!owner?.account_id) return null

  const { data, error } = await db
    .from('ai_configs')
    .select('provider, model, base_url, api_key')
    .eq('account_id', owner.account_id)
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
