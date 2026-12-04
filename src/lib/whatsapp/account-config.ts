/**
 * Picks which of an account's WhatsApp numbers (whatsapp_config rows)
 * a send should go out from (migration 061).
 *
 * - With a conversation: the number the customer last wrote to
 *   (`conversations.whatsapp_config_id`), when it still exists.
 * - Otherwise, or when that number was removed: the account default.
 *
 * Returns the full row, or null when the account has no number at all.
 * Callers decrypt `access_token` themselves, as before.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export async function loadWhatsAppConfig(
  db: Db,
  accountId: string,
  conversationId?: string | null,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any | null> {
  if (conversationId) {
    const { data: conv } = await db
      .from('conversations')
      .select('whatsapp_config_id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()
    const configId = conv?.whatsapp_config_id as string | null | undefined
    if (configId) {
      const { data: pinned } = await db
        .from('whatsapp_config')
        .select('*')
        .eq('id', configId)
        .eq('account_id', accountId)
        .maybeSingle()
      if (pinned) return pinned
    }
  }

  const { data: fallback } = await db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .eq('is_default', true)
    // `.single()` rather than `.maybeSingle()`: 0 rows comes back as an
    // error with null data, which is the same "not configured" answer.
    .single()
  return fallback ?? null
}
