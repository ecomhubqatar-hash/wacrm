'use client';

import { Fragment, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { BillingInfo } from '@/app/api/billing/route';
import { useBilling } from '@/hooks/use-billing';
import { formatMoney } from '@/lib/platform/plan';

/** Customer messages in the example chats. */
export const SHORT_CHAT = 4;
const LONG_CHAT = 10;

/** Only what rules and no-reply alerts can really do. */
const USE_CASES = ['upset', 'buy', 'refund', 'bulk', 'person', 'waiting'] as const;

/** Button that shows what AI Supervision is for and what it costs. */
export function AiSupervisionOffer() {
  const t = useTranslations('AiSupervision');
  const tGuide = useTranslations('AiGuide');
  const { info } = useBilling();
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>{t('button')}</DialogTrigger>
      <DialogContent
        // The first link is at the end: focusing it would open scrolled down.
        initialFocus={titleRef}
        className="max-h-[85vh] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">
            {t('title')}
          </DialogTitle>
        </DialogHeader>
        <section className="min-w-0 space-y-3">
          <h3 className="text-sm font-semibold text-foreground">{t('useCases')}</h3>
          <AiSupervisionUseCases />
        </section>
        <section className="min-w-0 space-y-3 text-sm text-foreground">
          <h3 className="font-semibold">{t('pricing')}</h3>
          <AiSupervisionPrices info={info} />
        </section>
        <div className="flex flex-wrap gap-2">
          {info && (
            <Link href="/settings?tab=billing" className={buttonVariants()}>
              {tGuide('seePlan')}
            </Link>
          )}
          <Link href="/agents/guide" className={buttonVariants({ variant: 'outline' })}>
            {t('creditsLink')}
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AiSupervisionUseCases() {
  const t = useTranslations('AiSupervision');
  return (
    <>
      <dl className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
        {USE_CASES.map((key) => (
          <div key={key} className="gap-4 px-4 py-3 sm:flex">
            <dt className="shrink-0 font-medium text-foreground sm:w-44">{t(`${key}.title`)}</dt>
            <dd className="mt-0.5 text-muted-foreground sm:mt-0">{t(`${key}.body`)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">{t('useCasesNote')}</p>
    </>
  );
}

/** The free trial and the packs, with the prices set on the Clients page. */
export function AiSupervisionPrices({ info }: { info: BillingInfo | null }) {
  const t = useTranslations('AiGuide');
  const tOffer = useTranslations('AiSupervision');
  const locale = useLocale();
  const settings = info?.settings;
  const packs = info?.ai_packs ?? [];
  const money = (amount: number) => formatMoney(amount, settings!.currency, locale);
  const chats = (credits: number, messages: number) =>
    t('about', { count: Math.floor(credits / messages) });

  return (
    <>
      {settings && settings.ai_trial_credits > 0 && (
        <p>{t('packTrial', { credits: settings.ai_trial_credits })}</p>
      )}
      {packs.length > 0 ? (
        <>
          <PriceTable
            head={[
              t('pack'),
              t('price'),
              t('credits'),
              t('chatsOf', { count: SHORT_CHAT }),
              t('chatsOf', { count: LONG_CHAT }),
            ]}
            rows={packs.map((pack) => [
              pack.name,
              <Fragment key="price">
                {t('perMonth', { price: money(pack.yearly_price / 12) })}
                <span className="block text-xs text-muted-foreground">
                  {t('billedYearly', { price: money(pack.yearly_price) })}
                </span>
              </Fragment>,
              pack.monthly_credits.toLocaleString(locale),
              chats(pack.monthly_credits, SHORT_CHAT),
              chats(pack.monthly_credits, LONG_CHAT),
            ])}
          />
          <p>{t('packsNote')}</p>
        </>
      ) : (
        <p>{tOffer('noPrices')}</p>
      )}
    </>
  );
}

/** The first column names the row; the rest are numbers. */
export function PriceTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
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
