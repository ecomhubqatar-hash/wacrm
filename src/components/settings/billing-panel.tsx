'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import type { BillingInfo } from '@/app/api/billing/route';
import { HowToPay } from '@/components/billing/how-to-pay';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useBilling } from '@/hooks/use-billing';
import { MAX_EXTRA_NUMBERS } from '@/lib/platform/number-limit';
import { formatDay, formatMoney } from '@/lib/platform/plan';
import { SettingsPanelHead } from './settings-panel-head';

/** Settings → Plan & billing: what the client pays and how to get more. */
export function BillingPanel() {
  const t = useTranslations('Billing');
  const { info, loading } = useBilling();

  return (
    <section>
      <SettingsPanelHead title={t('title')} description={t('description')} />
      {info ? (
        <div className="max-w-2xl space-y-6">
          <PlanSummary info={info} />
          <RequestNumbers info={info} />
          <AiAddonCard info={info} />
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
  const rows = [
    [
      t('perYear'),
      info.yearly_amount === null
        ? t('priceNotSet')
        : formatMoney(info.yearly_amount, info.settings.currency, locale),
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
  const price = info.settings.extra_number_price;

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
          {price === null
            ? t('moreNumbersDesc')
            : t('moreNumbersPrice', {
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

function AiAddonCard({ info }: { info: BillingInfo }) {
  const t = useTranslations('Billing');
  const locale = useLocale();
  const { refresh } = useBilling();
  const [sending, setSending] = useState(false);
  const price = info.settings.ai_addon_price;

  async function send(ai: boolean) {
    setSending(true);
    try {
      const res = await fetch('/api/billing/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ai }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success(t(ai ? 'requestSent' : 'requestCancelled'));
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
        <CardTitle>{t('ai')}</CardTitle>
        <CardDescription>
          {t('aiDesc')}{' '}
          {price !== null &&
            info.ai_addon !== 'free' &&
            t('aiPrice', { price: formatMoney(price, info.settings.currency, locale) })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {info.ai_addon !== 'off' ? (
          <p className="text-sm font-medium text-foreground">{t('aiUnlocked')}</p>
        ) : !info.can_manage ? (
          <p className="text-sm text-muted-foreground">{t('aiAdminsOnly')}</p>
        ) : info.ai_requested ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-foreground">{t('aiRequested')}</p>
            <Button variant="outline" size="sm" onClick={() => send(false)} disabled={sending}>
              {t('cancelRequest')}
            </Button>
          </div>
        ) : (
          <Button onClick={() => send(true)} disabled={sending}>
            {sending && <Loader2 className="size-4 animate-spin" />}
            {t('aiRequest')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
