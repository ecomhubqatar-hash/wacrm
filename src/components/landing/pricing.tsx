'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/platform/plan';
import { signupHref, startLabel, whatsappLink, type Period } from './content';
import type { PublicPrices } from './prices';
import s from './landing.module.css';

export function Pricing({ prices }: { prices: PublicPrices }) {
  const [chosen, setPeriod] = useState<Period>('yearly');
  const money = (amount: number) => formatMoney(amount, prices.currency, 'en');
  const { yearly, monthly } = prices;
  const period = monthly === null ? 'yearly' : chosen;
  const perMonth = period === 'monthly' ? monthly : yearly && yearly / 12;
  const [currency, amount] = perMonth ? money(perMonth).split(/\s/) : [];
  const href = signupHref(period);

  const included = [
    '1 WhatsApp API',
    'Shared inbox, customers, broadcasts, bots and sales board',
    'Your whole team, at no charge per person',
    prices.agentCredits &&
      `AI agent: ${prices.agentCredits.toLocaleString('en')} credits a month, about ${Math.floor(prices.agentCredits / 2).toLocaleString('en')} answers`,
    prices.supervisionCredits &&
      `AI Supervision: ${prices.supervisionCredits.toLocaleString('en')} credits once, to try it`,
  ].filter((line): line is string => !!line);

  const addOns = [
    ...(prices.extraNumber
      ? [
          {
            name: 'Extra WhatsApp Business account',
            about: 'Keep using the phone app, or add another WhatsApp API',
            yearly: prices.extraNumber,
          },
        ]
      : []),
    ...prices.packs.map((pack) => ({
      name: `AI Supervision ${pack.name}`,
      about: `${pack.monthly_credits.toLocaleString('en')} chat checks a month`,
      yearly: pack.yearly_price,
    })),
  ];

  return (
    <>
      <div className={s.plan}>
        <div className={s.planPrice}>
          <h3 className="text-xl font-semibold">Full CRM</h3>
          {monthly !== null && yearly !== null && (
            <div role="group" aria-label="How you pay" className={s.toggle}>
              {(['yearly', 'monthly'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={period === value}
                  onClick={() => setPeriod(value)}
                >
                  {value === 'yearly' ? 'Pay yearly' : 'Pay monthly'}
                </button>
              ))}
            </div>
          )}
          {amount ? (
            <>
              <p className={s.price}>
                <span>{currency}</span>
                <strong key={amount}>{amount}</strong>
                <span>a month</span>
              </p>
              <p className="mt-3 text-white/75">
                {period === 'yearly' && yearly
                  ? `Billed yearly: ${money(yearly)}`
                  : 'Billed every month'}
              </p>
            </>
          ) : (
            <p className="mt-6 text-2xl font-semibold">
              Message us for today&apos;s price
            </p>
          )}
          <Link href={href} className={cn(s.button, s.buttonMint, 'mt-8')}>
            {startLabel(prices.trialDays)}
          </Link>
          {prices.trialDays > 0 && (
            <p className="mt-4 text-[15px] text-white/75">
              No card needed. The free days come without AI.
            </p>
          )}
          {monthly === null && (
            <p className="mt-2 text-[15px] text-white/75">
              Want to pay month by month?{' '}
              <a
                href={whatsappLink(
                  'Hello, what does EcomHub CRM cost if I pay monthly?'
                )}
                className="text-white underline underline-offset-4"
              >
                Ask us
              </a>
            </p>
          )}
        </div>
        <ul className={s.included}>
          {included.map((line) => (
            <li key={line}>
              <Check aria-hidden="true" className="mt-1 size-5 shrink-0" />
              {line}
            </li>
          ))}
        </ul>
      </div>

      {addOns.length > 0 && (
        <>
          <h3 className={cn(s.display, 'mt-16 text-3xl')}>
            Add only what you need
          </h3>
          <p className={cn(s.quiet, 'mt-3 max-w-[60ch]')}>
            Add-ons go on top of the Full CRM plan and are{' '}
            {monthly === null
              ? 'billed yearly'
              : 'billed the way you pay for the plan'}
            . AI Supervision reads your chats, follows rules you write in your
            own words, and alerts your manager.
          </p>
          <ul className={s.addOns}>
            {addOns.map((addOn) => (
              <li key={addOn.name}>
                <Link href={href}>
                  <span className={s.addOnName}>
                    <b>{addOn.name}</b>
                    <span>{addOn.about}</span>
                  </span>
                  <span className={s.addOnPrice}>
                    <b>{money(addOn.yearly / 12)} a month</b>
                    {period === 'yearly' && (
                      <span>{money(addOn.yearly)} a year</span>
                    )}
                  </span>
                  <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {prices.agentTopups.length > 0 && (
        <p className={cn(s.quiet, 'mt-6 max-w-[75ch]')}>
          Need more AI agent answers? Extra credits are paid once and stay until
          you use them:{' '}
          {prices.agentTopups
            .map(
              (t) => `${t.credits.toLocaleString('en')} for ${money(t.price)}`
            )
            .join(', ')}
          . One answer takes 2 credits.
        </p>
      )}
    </>
  );
}
