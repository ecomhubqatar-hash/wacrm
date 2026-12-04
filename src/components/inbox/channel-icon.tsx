import { cn } from '@/lib/utils';

export type ChannelKind = 'whatsapp' | 'messenger' | 'instagram';

const COLORS: Record<ChannelKind, string> = {
  whatsapp: 'text-[#25D366]',
  messenger: 'text-[#0084FF]',
  instagram: 'text-[#E1306C]',
};

export const CHANNEL_NAMES: Record<ChannelKind, string> = {
  whatsapp: 'WhatsApp',
  messenger: 'Messenger',
  instagram: 'Instagram',
};

/** Small line icon for the channel a conversation lives on. */
export function ChannelIcon({
  channel,
  className,
}: {
  channel: ChannelKind;
  className?: string;
}) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: cn('size-3.5 shrink-0', COLORS[channel], className),
    'aria-hidden': true,
  };

  if (channel === 'messenger') {
    return (
      <svg {...common}>
        <path d="M12 3C7 3 3 6.7 3 11.3c0 2.6 1.3 4.9 3.3 6.4V21l3-1.7c.9.3 1.8.4 2.7.4 5 0 9-3.7 9-8.3S17 3 12 3Z" />
        <path d="m7.5 13.5 3-3.2 2 2 3.5-2.8-3 3.2-2-2Z" />
      </svg>
    );
  }
  if (channel === 'instagram') {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M3.5 20.5 5 16.3A8.5 8.5 0 1 1 8 19.2Z" />
      <path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.3-1.8-.9-.8.8c-1-.4-1.9-1.3-2.3-2.3l.8-.8-.9-1.8L9 9.5Z" />
    </svg>
  );
}

export function channelOf(conversation: { channel?: string | null }): ChannelKind {
  return conversation.channel === 'messenger' || conversation.channel === 'instagram'
    ? conversation.channel
    : 'whatsapp';
}
