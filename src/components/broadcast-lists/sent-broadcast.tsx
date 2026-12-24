'use client';

import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CheckCheck,
  CircleX,
  Clock,
  ExternalLink,
  MailQuestion,
  MessageSquareReply,
  MessageSquareX,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import type { Broadcast, MessageTemplate } from '@/types';

/** One template sent to the list, drawn as the message with its results. */
export function SentBroadcast({
  broadcast,
  template,
}: {
  broadcast: Broadcast;
  template: MessageTemplate | undefined;
}) {
  const t = useTranslations('BroadcastLists.sent');
  const locale = useLocale();
  const b = broadcast;
  const total = b.total_recipients;
  const waiting = Math.max(0, total - b.sent_count - b.failed_count);
  const percent = (value: number) =>
    new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
      total > 0 ? value / total : 0,
    );

  const rows = [
    { key: 'sent', value: b.sent_count, icon: Check },
    { key: 'delivered', value: b.delivered_count, icon: CheckCheck },
    { key: 'unread', value: Math.max(0, b.delivered_count - b.read_count), icon: MailQuestion },
    { key: 'read', value: b.read_count, icon: CheckCheck, tone: 'text-sky-600 dark:text-sky-400' },
    { key: 'replied', value: b.replied_count, icon: MessageSquareReply },
    {
      key: 'noReply',
      value: Math.max(0, b.delivered_count - b.replied_count),
      icon: MessageSquareX,
    },
    ...(waiting > 0 ? [{ key: 'waiting', value: waiting, icon: Clock }] : []),
    { key: 'failed', value: b.failed_count, icon: CircleX, tone: 'text-destructive' },
  ];

  return (
    <article className="border-primary/20 ml-auto bg-[color-mix(in_oklch,var(--primary)_10%,var(--card))] w-full max-w-md overflow-hidden rounded-xl border shadow-xs">
      <div className="px-4 pt-3 pb-2">
        <p dir="auto" className="text-foreground text-sm font-semibold">
          {b.name}
        </p>
        {template?.header_type === 'text' && template.header_content && (
          <p dir="auto" className="text-foreground mt-2 text-sm font-medium">
            {template.header_content}
          </p>
        )}
        <p dir="auto" className="text-foreground mt-1 line-clamp-6 text-sm whitespace-pre-line">
          {template?.body_text ?? t('templateName', { name: b.template_name })}
        </p>
        {template?.footer_text && (
          <p dir="auto" className="text-muted-foreground mt-1 text-xs">
            {template.footer_text}
          </p>
        )}
        <p className="text-muted-foreground mt-1 text-right text-xs">
          {new Date(b.created_at).toLocaleTimeString(locale, {
            hour: 'numeric',
            minute: '2-digit',
          })}
        </p>
      </div>
      <ul className="divide-primary/15 border-primary/15 divide-y border-t">
        {rows.map(({ key, value, icon: Icon, tone }) => (
          <li key={key}>
            <Link
              href={`/broadcasts/${b.id}?show=${key}`}
              className="hover:bg-primary/5 focus-visible:ring-ring flex h-10 items-center gap-3 px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset"
            >
              <Icon className={`size-4 shrink-0 ${tone ?? 'text-muted-foreground'}`} aria-hidden />
              <span className="text-foreground">{t(key, { count: value })}</span>
              <span className="text-muted-foreground tabular-nums">{percent(value)}</span>
              {key === 'failed' && value > 0 && (
                <span className="text-destructive ml-auto text-xs font-medium">{t('reasons')}</span>
              )}
              <ArrowRight
                className={`text-muted-foreground size-4 shrink-0 ${key === 'failed' && value > 0 ? '' : 'ml-auto'}`}
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>
      {(template?.buttons ?? []).map((button, index) => (
        <p
          key={index}
          className="border-primary/15 flex h-10 items-center justify-center gap-2 border-t text-sm font-medium text-sky-700 dark:text-sky-400"
        >
          {button.type === 'URL' && <ExternalLink className="size-4" aria-hidden />}
          {button.text}
        </p>
      ))}
    </article>
  );
}
