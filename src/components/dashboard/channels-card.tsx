'use client'

import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ChannelIcon, CHANNEL_NAMES } from '@/components/inbox/channel-icon'
import type { ChannelStats } from '@/lib/dashboard/channels'
import { Skeleton } from './skeleton'

const BAR_CLASS: Record<ChannelStats['channel'], string> = {
  whatsapp: 'bg-[#25D366]',
  messenger: 'bg-[#0084FF]',
  instagram: 'bg-[#E1306C]',
}

/** Messages per platform: WhatsApp, Messenger, Instagram. */
export function ChannelsCard({
  stats,
  days,
}: {
  stats: ChannelStats[] | null | undefined
  days: number
}) {
  const t = useTranslations('Dashboard.overview.channels')
  const format = useFormatter()
  const total = Math.max(1, ...(stats ?? []).map((s) => s.received))

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description', { days })}</CardDescription>
        <CardAction>
          <Link href="/settings?tab=social" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            {t('link')}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {stats === undefined ? (
          <Skeleton className="h-32" />
        ) : stats === null ? (
          <p className="text-sm text-muted-foreground">{t('unavailable')}</p>
        ) : (
          <ul className="space-y-4">
            {stats.map((s) => (
              <li key={s.channel}>
                <Link
                  href={`/inbox?platform=${s.channel}`}
                  className="block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <ChannelIcon channel={s.channel} className="size-4" />
                      {CHANNEL_NAMES[s.channel]}
                    </span>
                    <span className="tabular-nums text-foreground">
                      {t("received", { count: format.number(s.received) })}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full ${BAR_CLASS[s.channel]}`}
                      style={{ width: `${(s.received / total) * 100}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t('detail', { conversations: s.conversations, unread: s.unread })}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
