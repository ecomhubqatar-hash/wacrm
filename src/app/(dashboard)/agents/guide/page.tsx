'use client';

import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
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
import { CREDITS_PER_USE, formatMoney } from '@/lib/platform/plan';

/** Customer messages in the example chats. */
const SHORT_CHAT = 4;
const LONG_CHAT = 10;

/**
 * How AI credits work, for clients. Open to everyone, also while the AI
 * pack is locked, so they can read it before buying. Packs and prices are the ones
 * set on the Clients page.
 */
export default function AiGuidePage() {
  const t = useTranslations('AiGuide');
  const locale = useLocale();
  const { info, loading } = useBilling();
  if (loading) {
    return <Loader2 className="mx-auto my-12 size-6 animate-spin text-muted-foreground" />;
  }
  const settings = info?.settings;
  const packs = info?.ai_packs ?? [];
  const topups = settings?.agent_topups ?? [];
  const money = (amount: number) => formatMoney(amount, settings!.currency, locale);
  const about = (credits: number, perUse: number) =>
    t('about', { count: Math.floor(credits / perUse) });

  return (
    <article className="max-w-3xl space-y-8 pb-8">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      <Section title={t('agentTitle')}>
        <p>{t('agentBody')}</p>
        {settings && (
          <p>
            {t('agentIncluded', {
              credits: settings.ai_included_credits,
              answers: Math.floor(settings.ai_included_credits / CREDITS_PER_USE.agent),
            })}
          </p>
        )}
        <p>{t('agentCost')}</p>
        <p>
          {t('agentExample', {
            messages: SHORT_CHAT,
            credits: SHORT_CHAT * CREDITS_PER_USE.agent,
          })}
        </p>
        <List items={[t('agentUse1'), t('agentUse2')]} />
        {topups.length > 0 && (
          <>
            <p>{t('agentTopup')}</p>
            <GuideTable
              head={[t('extraCredits'), t('answers'), t('price')]}
              rows={topups.map((offer) => [
                offer.credits.toLocaleString(locale),
                about(offer.credits, CREDITS_PER_USE.agent),
                t('once', { price: money(offer.price) }),
              ])}
            />
          </>
        )}
      </Section>

      <Section title={t('packTitle')}>
        <p>{t('packBody')}</p>
        <p>{t('packCost')}</p>
        {settings && settings.ai_trial_credits > 0 && (
          <p>{t('packTrial', { credits: settings.ai_trial_credits })}</p>
        )}
        {packs.length > 0 && (
          <>
            <GuideTable
              head={[
                t('pack'),
                t('credits'),
                t('chatsOf', { count: SHORT_CHAT }),
                t('chatsOf', { count: LONG_CHAT }),
                t('price'),
              ]}
              rows={packs.map((pack) => [
                pack.name,
                pack.monthly_credits.toLocaleString(locale),
                about(pack.monthly_credits, SHORT_CHAT),
                about(pack.monthly_credits, LONG_CHAT),
                <Fragment key="price">
                  {t('perMonth', { price: money(pack.yearly_price / 12) })}
                  <span className="block text-xs text-muted-foreground">
                    {t('billedYearly', { price: money(pack.yearly_price) })}
                  </span>
                </Fragment>,
              ])}
            />
            <p>{t('packsNote')}</p>
          </>
        )}
      </Section>

      <Section title={t('zeroTitle')}>
        <p>{t('zeroBody')}</p>
        <List
          items={[
            t('zeroAgent'),
            t('zeroUpgrade'),
            settings?.ai_topup_credits != null && settings.ai_topup_price != null
              ? t('zeroTopup', {
                  credits: settings.ai_topup_credits,
                  price: money(settings.ai_topup_price),
                })
              : null,
          ]}
        />
        <p>{t('resetBody')}</p>
      </Section>

      <Section title={t('freeTitle')}>
        <List items={[t('free1'), t('free2'), t('free3'), t('free4'), t('free5')]} />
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

/** The first column names the row; the rest are numbers. */
function GuideTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="rounded-lg border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((cell, i) => (
              <TableHead key={cell} className={i > 0 ? 'text-right' : undefined}>
                {cell}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, r) => (
            <TableRow key={r}>
              {row.map((cell, i) => (
                <TableCell
                  key={i}
                  className={i > 0 ? 'text-right tabular-nums' : 'font-medium tabular-nums'}
                >
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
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
