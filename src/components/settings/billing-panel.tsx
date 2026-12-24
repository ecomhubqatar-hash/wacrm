'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import type { BillingInfo } from '@/app/api/billing/route';
import { AiCreditsLine } from '@/components/billing/ai-credits-line';
import { HowToPay } from '@/components/billing/how-to-pay';
import { PlanChoice } from '@/components/billing/plan-choice';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useBilling } from '@/hooks/use-billing';
import { MAX_EXTRA_NUMBERS } from '@/lib/platform/number-limit';
import { formatDay, formatMoney, trialDaysLeft } from '@/lib/platform/plan';
import { SettingsPanelHead } from './settings-panel-head';

/** Settings → Plan & billing: what the client pays and how to get more. */
export function BillingPanel() {
  const t = useTranslations('Billing');
  const { info, loading } = useBilling();
  // Add-ons come after choosing a plan.
  const inTrial = info?.state === 'trial';

  return (
    <section>
      <SettingsPanelHead title={t('title')} description={t('description')} />
      {info && inTrial ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>
              {t('trialTitle', { days: trialDaysLeft(info.trial_ends_at ?? '') })}
            </CardTitle>
            <CardDescription>{t('trialBody')}</CardDescription>
          </CardHeader>
          <CardContent>
            {info.can_manage ? (
              <PlanChoice info={info} />
            ) : (
              <p className="text-sm text-foreground">{t('askAdmin')}</p>
            )}
          </CardContent>
        </Card>
      ) : info ? (
        <div className="max-w-2xl space-y-6">
          <PlanSummary info={info} />
          <RequestNumbers info={info} />
          <AiAgentCard info={info} />
          <AiPackCard info={info} />
          <Card>
            <CardHeader>
              <CardTitle>{t('howToPay')}</CardTitle>
            </CardHeader>
            <CardContent>
              <HowToPay info={info} />
            </CardContent>
          </Card>
        </div>
      ) : loading ? (
        <Loader2 className="mx-auto my-12 size-6 animate-spin text-muted-foreground" />
      ) : (
        <p className="text-sm text-muted-foreground">{t('unavailable')}</p>
      )}
    </section>
  );
}

function PlanSummary({ info }: { info: BillingInfo }) {
  const t = useTranslations('Billing');
  const locale = useLocale();
  const paidMonthly = info.billing_period === 'monthly';
  const amount = paidMonthly ? info.monthly_amount : info.yearly_amount;
  const rows = [
    [
      t(paidMonthly ? 'perMonth' : 'perYear'),
      amount === null
        ? t('priceNotSet')
        : formatMoney(amount, info.settings.currency, locale),
    ],
    [t('paidUntil'), info.paid_until ? formatDay(info.paid_until, locale) : t('noEndDate')],
    [
      t('numbers'),
      t('numbersUsed', { used: info.numbers_used, limit: info.number_limit }),
    ],
  ];
  return (
    <dl className="divide-y divide-border rounded-lg border border-border bg-card">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-3">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-right text-sm font-medium tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function RequestNumbers({ info }: { info: BillingInfo }) {
  const t = useTranslations('Billing');
  const locale = useLocale();
  const { refresh } = useBilling();
  const [count, setCount] = useState('1');
  const [sending, setSending] = useState(false);
  const requested = info.requested_extra_numbers;
  const paidMonthly = info.billing_period === 'monthly';
  const yearlyPrice = info.settings.extra_number_price;
  const price = yearlyPrice !== null && paidMonthly ? yearlyPrice / 12 : yearlyPrice;

  async function send(numbers: number) {
    setSending(true);
    try {
      const res = await fetch('/api/billing/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ numbers }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success(t(numbers ? 'requestSent' : 'requestCancelled'));
      await refresh();
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t('requestFailed'));
    } finally {
      setSending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('moreNumbers')}</CardTitle>
        <CardDescription>
          {t('moreNumbersDesc')}{' '}
          {price !== null &&
            t(paidMonthly ? 'moreNumbersPriceMonthly' : 'moreNumbersPrice', {
              price: formatMoney(price, info.settings.currency, locale),
            })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!info.can_manage ? (
          <p className="text-sm text-muted-foreground">{t('adminsOnly')}</p>
        ) : requested > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-foreground">{t('requested', { count: requested })}</p>
            <Button variant="outline" size="sm" onClick={() => send(0)} disabled={sending}>
              {t('cancelRequest')}
            </Button>
          </div>
        ) : (
          <form
            className="flex items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(Number(count));
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="extra-numbers">{t('howMany')}</Label>
              <Input
                id="extra-numbers"
                type="number"
                min={1}
                max={MAX_EXTRA_NUMBERS}
                step={1}
                required
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="w-24"
              />
            </div>
            <Button type="submit" disabled={sending}>
              {sending && <Loader2 className="size-4 animate-spin" />}
              {t('request')}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

type AiWish = { agent_topup: number } | { ai: boolean; pack_id?: string } | { ai_topup: boolean };

/** Sends a wish to the platform owner, or takes it back (0 or false). */
function useAiRequest() {
  const t = useTranslations('Billing');
  const { refresh } = useBilling();
  const [sending, setSending] = useState(false);

  async function send(wish: AiWish) {
    setSending(true);
    try {
      const res = await fetch('/api/billing/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wish),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      const asking =
        'ai' in wish ? wish.ai : 'ai_topup' in wish ? wish.ai_topup : wish.agent_topup > 0;
      toast.success(t(asking ? 'requestSent' : 'requestCancelled'));
      await refresh();
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t('requestFailed'));
    } finally {
      setSending(false);
    }
  }
  return { sending, send };
}

/** The AI agent, which every plan has: credits used, and extra ones to buy. */
function AiAgentCard({ info }: { info: BillingInfo }) {
  const t = useTranslations('Billing');
  const locale = useLocale();
  const { sending, send } = useAiRequest();
  const { agent_topups: topups, currency } = info.settings;
  const asked = info.agent_topup_requested;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('agent')}</CardTitle>
        <CardDescription>
          {t('agentDesc')} <GuideLink />
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {info.agent_credits ? (
          <>
            <AiCreditsLine balance="agent" credits={info.agent_credits} />
            {topups.length > 0 && (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {topups.map((offer) => (
                  <OfferRow
                    key={offer.credits}
                    title={t('extraCredits', { count: offer.credits })}
                    price={t('paidOnce', { price: formatMoney(offer.price, currency, locale) })}
                  >
                    {info.can_manage && !asked && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={sending}
                        aria-label={`${t('add')}: ${t('extraCredits', { count: offer.credits })}`}
                        onClick={() => send({ agent_topup: offer.credits })}
                      >
                        {t('add')}
                      </Button>
                    )}
                  </OfferRow>
                ))}
              </ul>
            )}
            {topups.length > 0 && (
              <p className="text-xs text-muted-foreground">{t('extraCreditsDesc')}</p>
            )}
            {info.can_manage && asked !== null && (
              <PendingRequest
                text={t('agentTopupRequested', { count: asked })}
                disabled={sending}
                onCancel={() => send({ agent_topup: 0 })}
              />
            )}
          </>
        ) : (
          <p className="text-sm text-foreground">{t('ownerNotCounted')}</p>
        )}
      </CardContent>
    </Card>
  );
}

function GuideLink() {
  const t = useTranslations('Billing');
  return (
    <Link
      href="/agents/guide"
      className="font-medium text-primary underline-offset-2 hover:underline"
    >
      {t('aiGuideLink')}
    </Link>
  );
}

/** The AI pack for rules and alerts: a free trial, then packs to choose from. */
function AiPackCard({ info }: { info: BillingInfo }) {
  const t = useTranslations('Billing');
  const locale = useLocale();
  const { sending, send } = useAiRequest();
  const { ai_topup_credits: topupCredits, ai_topup_price: topupPrice, currency } = info.settings;
  const money = (amount: number) => formatMoney(amount, currency, locale);
  const onPack = info.ai_addon === 'paid' || info.ai_addon === 'free';
  const current = !onPack ? undefined : info.ai_packs.find((p) => p.id === info.ai_pack_id);
  const asked = info.ai_packs.find((p) => p.id === info.ai_requested_pack_id);
  // Only the platform owner's workspace is unlocked without a pack.
  const offers = !onPack || current ? info.ai_packs : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('ai')}</CardTitle>
        <CardDescription>
          {t('aiDesc')} <GuideLink />
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {info.pack_credits && <AiCreditsLine balance="pack" credits={info.pack_credits} />}
        {onPack && !current && (
          <p className="text-sm text-foreground">{t('ownerNotCounted')}</p>
        )}
        {offers.length > 0 && (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {offers.map((pack) => (
              <OfferRow
                key={pack.id}
                title={pack.name}
                detail={t('creditsPerMonth', { count: pack.monthly_credits })}
                price={t('pricePerMonth', { price: money(pack.yearly_price / 12) })}
                billing={
                  info.billing_period === 'yearly'
                    ? t('billedYearly', { price: money(pack.yearly_price) })
                    : undefined
                }
              >
                {pack.id === current?.id ? (
                  <span className="text-sm text-muted-foreground">{t('yourPack')}</span>
                ) : (
                  info.can_manage &&
                  !info.ai_requested &&
                  (!current || pack.monthly_credits > current.monthly_credits) && (
                    <Button
                      size="sm"
                      disabled={sending}
                      aria-label={`${t(current ? 'upgrade' : 'choose')}: ${pack.name}`}
                      onClick={() => send({ ai: true, pack_id: pack.id })}
                    >
                      {t(current ? 'upgrade' : 'choose')}
                    </Button>
                  )
                )}
              </OfferRow>
            ))}
            {current && topupCredits !== null && topupPrice !== null && (
              <OfferRow
                title={t('extraCredits', { count: topupCredits })}
                detail={t('extraCreditsDesc')}
                price={t('paidOnce', { price: money(topupPrice) })}
              >
                {info.can_manage && !info.ai_topup_requested && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={sending}
                    onClick={() => send({ ai_topup: true })}
                  >
                    {t('addCredits')}
                  </Button>
                )}
              </OfferRow>
            )}
          </ul>
        )}
        {info.can_manage ? (
          <>
            {info.ai_requested && (
              <PendingRequest
                text={asked ? t('packRequested', { name: asked.name }) : t('aiRequested')}
                disabled={sending}
                onCancel={() => send({ ai: false })}
              />
            )}
            {info.ai_topup_requested && (
              <PendingRequest
                text={t('topupRequested')}
                disabled={sending}
                onCancel={() => send({ ai_topup: false })}
              />
            )}
            {!onPack && offers.length === 0 && !info.ai_requested && (
              <Button onClick={() => send({ ai: true })} disabled={sending}>
                {sending && <Loader2 className="size-4 animate-spin" />}
                {t('aiRequest')}
              </Button>
            )}
          </>
        ) : (
          !onPack && <p className="text-sm text-muted-foreground">{t('aiAdminsOnly')}</p>
        )}
      </CardContent>
    </Card>
  );
}

function OfferRow({
  title,
  detail,
  price,
  billing,
  children,
}: {
  title: string;
  detail?: string;
  price: string;
  billing?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
      <div className="min-w-40 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
      <p className="text-right text-sm tabular-nums text-foreground">
        {price}
        {billing && <span className="block text-xs text-muted-foreground">{billing}</span>}
      </p>
      <div className="flex min-w-24 justify-end">{children}</div>
    </li>
  );
}

function PendingRequest({
  text,
  disabled,
  onCancel,
}: {
  text: string;
  disabled: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations('Billing');
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-foreground">{text}</p>
      <Button variant="outline" size="sm" onClick={onCancel} disabled={disabled}>
        {t('cancelRequest')}
      </Button>
    </div>
  );
}
