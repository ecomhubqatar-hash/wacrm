import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'

/** The number's Meta ids + decrypted token, scoped to the caller's workspace. */
export async function loadNumber(
  supabase: SupabaseClient,
  accountId: string,
  id: string,
): Promise<{ phoneNumberId: string; accessToken: string } | null> {
  const { data } = await supabase
    .from('whatsapp_config')
    .select('phone_number_id, access_token')
    .eq('id', id)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data) return null
  try {
    return { phoneNumberId: data.phone_number_id as string, accessToken: decrypt(data.access_token as string) }
  } catch {
    return null
  }
}
