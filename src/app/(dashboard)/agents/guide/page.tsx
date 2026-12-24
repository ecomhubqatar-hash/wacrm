'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { buttonVariants } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useBilling } from '@/hooks/use-billing';
import { AI_ANSWER_CREDITS, formatMoney } from '@/lib/platform/plan';

/** Customer messages in the example chats. */
const SHORT_CHAT = 4;
const LONG_CHAT = 10;

/**
 * How AI credits work, for clients. Open to everyone, also while AI is
 * locked, so they can read it before buying. Packs and prices are the ones
 * set on the Clients page.
 */
export default function AiGuidePage() {
  const t = useTranslations('AiGuide');
  const locale = useLocale();
  const { info } = useBilling();
  const packs = info?.ai_packs ?? [];
  const { ai_topup_credits: topupCredits, ai_topup_price: topupPrice } = info?.settings ?? {};
  const money = (amount: number) => formatMoney(amount, info!.settings.currency, locale);
  const chats = (credits: number, messages: number) =>
    t('about', { count: Math.floor(credits / (messages * AI_ANSWER_CREDITS)) });

  return (
    <article className="max-w-2xl space-y-8 pb-8">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      <Section title={t('creditTitle')}>
        <p>{t('creditBody')}</p>
        <p>{t('creditExample', { messages: SHORT_CHAT, credits: SHORT_CHAT * AI_ANSWER_CREDITS })}</p>
      </Section>

      {packs.length > 0 && (
        <Section title={t('packsTitle')}>
          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('pack')}</TableHead>
                  <TableHead className="text-right">{t('credits')}</TableHead>
                  <TableHead className="text-right">{t('price')}</TableHead>
                  <TableHead className="text-right">
                    {t('chatsOf', { count: SHORT_CHAT })}
                  </TableHead>
                  <TableHead className="text-right">{t('chatsOf', { count: LONG_CHAT })}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {packs.map((pack) => (
                  <TableRow key={pack.id}>
                    <TableCell className="font-medium">{pack.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {pack.monthly_credits.toLocaleString(locale)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {t('perMonth', { price: money(pack.yearly_price / 12) })}
                      <span className="block text-xs text-muted-foreground">
                        {t('billedYearly', { price: money(pack.yearly_price) })}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {chats(pack.monthly_credits, SHORT_CHAT)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {chats(pack.monthly_credits, LONG_CHAT)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p>{t('packsNote')}</p>
        </Section>
      )}

      <Section title={t('usesTitle')}>
        <List items={[t('uses1'), t('uses2'), t('uses3'), t('uses4')]} />
      </Section>

      <Section title={t('freeTitle')}>
        <List
          items={[t('free1'), t('free2'), t('free3'), t('free4'), t('free5'), t('free6')]}
        />
      </Section>

      <Section title={t('zeroTitle')}>
        <p>{t('zeroBody')}</p>
        <List
          items={[
            t('zeroUpgrade'),
            topupCredits != null && topupPrice != null
              ? t('zeroTopup', { credits: topupCredits, price: money(topupPrice) })
              : null,
          ]}
        />
        <p>{t('resetBody')}</p>
      </Section>

      <Section title={t('metaTitle')}>
        <p>{t('metaBody')}</p>
      </Section>

      {info && (
        <Link href="/settings?tab=billing" className={buttonVariants()}>
          {t('seePlan')}
        </Link>
      )}
    </article>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 text-sm leading-relaxed text-foreground">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function List({ items }: { items: (string | null)[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((item) => item && <li key={item}>{item}</li>)}
    </ul>
  );
}
