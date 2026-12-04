/** A non-WhatsApp messaging channel connected through a Facebook Page. */
export type SocialPlatform = 'messenger' | 'instagram'

/** Every place a conversation can live (conversations.channel, migration 062). */
export type ConversationChannel = 'whatsapp' | SocialPlatform

export function isSocialChannel(
  channel: string | null | undefined,
): channel is SocialPlatform {
  return channel === 'messenger' || channel === 'instagram'
}
