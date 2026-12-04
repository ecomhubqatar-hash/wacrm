import type { SupabaseClient } from '@supabase/supabase-js'

export const CHANNELS = ['whatsapp', 'messenger', 'instagram'] as const
export type Channel = (typeof CHANNELS)[number]

export interface ChannelStats {
  channel: Channel
  /** Customer messages received in the range. */
  received: number
  /** Conversations with any activity in the range. */
  conversations: number
  /** Conversations with unread messages right now. */
  unread: number
}

/**
 * Per-platform numbers for the dashboard (migration 062). Returns null
 * when the `channel` column does not exist yet, so the card can hide.
 */
export async function loadChannelStats(
  db: SupabaseClient,
  days: number,
): Promise<ChannelStats[] | null> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

  const results = await Promise.all(
    CHANNELS.map(async (channel) => {
      const [received, conversations, unread] = await Promise.all([
        db
          .from('messages')
          .select('id, conversations!inner(channel)', { count: 'exact', head: true })
          .eq('conversations.channel', channel)
          .eq('sender_type', 'customer')
          .gte('created_at', since),
        db
          .from('conversations')
          .select('id', { count: 'exact', head: true })
          .eq('channel', channel)
          .gte('last_message_at', since),
        db
          .from('conversations')
          .select('id', { count: 'exact', head: true })
          .eq('channel', channel)
          .gt('unread_count', 0),
      ])
      if (received.error || conversations.error || unread.error) return null
      return {
        channel,
        received: received.count ?? 0,
        conversations: conversations.count ?? 0,
        unread: unread.count ?? 0,
      }
    }),
  )
  if (results.some((r) => r === null)) return null
  return results as ChannelStats[]
}
