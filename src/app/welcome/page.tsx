import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Familjen_Grotesk } from 'next/font/google';
import { getTranslations } from 'next-intl/server';
import { MapPin, Phone } from 'lucide-react';

import { cn } from '@/lib/utils';
import { BrandMark } from '@/components/auth/brand-mark';
import { ChannelIcon } from '@/components/inbox/channel-icon';
import {
  CONTACT,
  DETAILS,
  mapLink,
  META_FEES,
  META_FEES_URL,
  questions,
  signupHref,
  startLabel,
  whatsappLink,
} from '@/components/landing/content';
import { HeroDots } from '@/components/landing/hero-dots';
import { loadPublicPrices } from '@/components/landing/prices';
import { Pricing } from '@/components/landing/pricing';
import { Story } from '@/components/landing/story';
import s from '@/components/landing/landing.module.css';

const displayFont = Familjen_Grotesk({
  variable: '--font-auth',
  subsets: ['latin'],
});

/** A price changed on the Clients page shows here within a minute. */
export const revalidate = 60;

const DESCRIPTION =
  'A WhatsApp API platform for your whole team: one shared inbox, broadcasts and bots. Based in Doha, priced in Qatari riyals.';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('AuthShell');
  const title = `${t('brand')}: your whole team on one WhatsApp API`;
  return {
    title: { absolute: title },
    description: DESCRIPTION,
    openGraph: { title, description: DESCRIPTION, type: 'website' },
  };
}

const HELLO = whatsappLink('Hello, I want to know more about EcomHub CRM.');

function WhatsappButton({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={HELLO}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      <ChannelIcon channel="whatsapp" className="size-6 text-current" />
      {children}
    </a>
  );
}

export default async function WelcomePage() {
  const [t, prices] = await Promise.all([
    getTranslations('AuthShell'),
    loadPublicPrices(),
  ]);
  const { trialDays } = prices;
  const start = startLabel(trialDays);
  const brand = (
    <span className="flex items-center gap-2.5">
      <BrandMark />
      <span className={cn(s.display, 'text-xl')}>{t('brand')}</span>
    </span>
  );

  return (
    <div className={cn(displayFont.variable, s.page)}>
      <a href="#main" className={s.skip}>
        Skip to content
      </a>

      <header className={s.nav}>
        <Link href="/welcome" aria-label={t('brand')}>
          {brand}
        </Link>
        <nav aria-label="Main" className={s.navLinks}>
          <a href="#how">How it works</a>
          <a href="#pricing">Pricing</a>
          <a href="#details">All details</a>
          <a href="#contact">Contact</a>
        </nav>
        <div className="flex items-center gap-1 sm:gap-3">
          <Link href="/login" className={s.signIn}>
            Sign in
          </Link>
          <Link
            href={signupHref()}
            className={cn(s.button, s.buttonMint, s.navStart)}
          >
            {start}
          </Link>
        </div>
      </header>

      <main id="main">
        <section className={s.hero}>
          <HeroDots className={s.heroDots} />
          <div className={s.heroText}>
            <h1 className={s.display}>Your whole team on one WhatsApp API</h1>
            <p>
              Answer every customer from one shared inbox, send broadcasts, and
              let bots handle the common questions. We are based in Doha, and
              you pay in riyals.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={signupHref()} className={cn(s.button, s.buttonMint)}>
                {start}
              </Link>
              <a href="#pricing" className={cn(s.button, s.buttonLine)}>
                See the price
              </a>
            </div>
            {trialDays > 0 && (
              <p className={s.heroNote}>
                No card needed. AI opens when you pay.
              </p>
            )}
          </div>
        </section>

        <section id="how" className={s.section}>
          <h2 className={cn(s.display, s.h2)}>
            Follow Maryam from her first message to her next order
          </h2>
          <p className={cn(s.quiet, 'mt-4 max-w-[60ch] text-lg')}>
            Maryam is an example customer. The screens are drawn from the real
            app.
          </p>
          <Story />
        </section>

        <section id="pricing" className={cn(s.section, s.pricing)}>
          <h2 className={cn(s.display, s.h2)}>
            One plan with everything in it
          </h2>
          {trialDays > 0 && (
            <p className={cn(s.quiet, 'mt-4 max-w-[60ch] text-lg')}>
              Look around free for {trialDays} days. After that your account
              closes until you choose how to pay, and what you set up stays
              saved.
            </p>
          )}
          <Pricing prices={prices} />
          <div id="meta-fees" className={s.fees}>
            <h3 className={cn(s.display, 'text-3xl')}>
              WhatsApp message fees are extra
            </h3>
            <p className={cn(s.quiet, 'mt-3 max-w-[60ch]')}>
              Meta, the company behind WhatsApp, charges for some messages. You
              pay Meta directly, on top of our price. The fee depends on your
              customer’s country and the type of message.
            </p>
            <dl>
              {META_FEES.map(({ when, fee }) => (
                <div key={when}>
                  <dt>{when}</dt>
                  <dd>{fee}</dd>
                </div>
              ))}
            </dl>
            <a href={META_FEES_URL} target="_blank" rel="noopener noreferrer">
              See the fees on Meta’s official page
            </a>
          </div>
        </section>

        <section id="details" className={cn(s.section, s.details)}>
          <h2 className={cn(s.display, s.h2)}>Everything it does</h2>
          <div className={s.detailRows}>
            {DETAILS.map((group) => (
              <div key={group.title}>
                <h3 className={s.display}>{group.title}</h3>
                <ul>
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
            <div>
              <h3 className={s.display}>AI, with a paid plan</h3>
              <ul>
                <li>The AI agent answers customers from what you teach it</li>
                <li>It passes the chat to your team when it can’t help</li>
                <li>It can suggest replies that your team edits and sends</li>
                <li>
                  AI Supervision checks chats against rules in your own words
                </li>
                <li>
                  Alerts for your manager, also when a customer waits too long
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section className={s.section}>
          <h2 className={cn(s.display, s.h2)}>Before you start</h2>
          <div className={s.faq}>
            {questions(trialDays).map(({ q, a }) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="contact" className={s.contact}>
          <div>
            <h2 className={cn(s.display, s.h2)}>
              Talk to us, or visit us in Al Hilal
            </h2>
            <WhatsappButton className={cn(s.button, s.buttonMint, 'mt-8')}>
              Message us on WhatsApp
            </WhatsappButton>
          </div>
          <address>
            <a href={`tel:+${CONTACT.phoneDigits}`}>
              <Phone aria-hidden="true" className="mt-1 size-5 shrink-0" />
              <span className="text-2xl font-semibold tabular-nums">
                {CONTACT.phone}
              </span>
            </a>
            <a href={mapLink} target="_blank" rel="noopener noreferrer">
              <MapPin aria-hidden="true" className="mt-1 size-5 shrink-0" />
              <span>
                {CONTACT.address.map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
                <span className="mt-1 block underline underline-offset-4">
                  Open in Maps
                </span>
              </span>
            </a>
          </address>
        </section>
      </main>

      <footer className={s.footer}>
        {brand}
        <span className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/login">Sign in</Link>
          <Link href="/privacy">{t('privacy')}</Link>
          <Link href="/terms">Terms</Link>
        </span>
        <small>WhatsApp, Instagram and Facebook are trademarks of Meta.</small>
      </footer>

      <WhatsappButton className={s.float}>
        <span>WhatsApp us</span>
      </WhatsappButton>
    </div>
  );
}
