import type { Metadata } from "next";

import { GRACE_DAYS } from "@/lib/platform/plan";
import { TERMS_DRAFT, TERMS_VERSION } from "@/lib/platform/terms";

export const metadata: Metadata = {
  title: "Terms and Conditions · EcomHub CRM",
  robots: TERMS_DRAFT ? { index: false } : undefined,
};

// Meta's rules below were read on 24 December 2026.
const META = {
  policy: "https://whatsappbusiness.com/policy/",
  terms: "https://www.whatsapp.com/legal/WhatsApp-Terms-for-WhatsApp-Business-Platform",
  billing: "https://www.whatsapp.com/legal/meta-terms-whatsapp-business",
  optIn: "https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in",
  enforcement:
    "https://developers.facebook.com/documentation/business-messaging/whatsapp/policy-enforcement/",
};

/**
 * Terms for clients who use the CRM for their own business. They accept
 * TERMS_VERSION before their workspace opens (migration 077).
 */
export default function TermsPage() {
  const updated = new Date(TERMS_VERSION).toLocaleDateString("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  });
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-[15px] leading-relaxed text-foreground">
      <h1 className="text-3xl font-semibold tracking-tight">Terms and Conditions</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {updated}</p>
      {TERMS_DRAFT && (
        <p className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          Draft. A lawyer still has to check this text, and the highlighted blanks have to be
          filled in.
        </p>
      )}

      <Section title="1. Who these terms are between">
        <p>
          These terms are between <Blank>registered company name</Blank>, commercial registration{" "}
          <Blank>number</Blank>, <Blank>registered address</Blank> (&quot;we&quot;), and the
          business that opens an account in EcomHub CRM (&quot;you&quot;). The person who accepts
          them confirms that they may do so for that business.
        </p>
        <p>You are responsible for what the people you invite to your account do in it.</p>
      </Section>

      <Section title="2. What you get">
        <p>
          EcomHub CRM is an online inbox and customer list that works with WhatsApp through
          Meta&apos;s official business platform. Your plan includes 1 WhatsApp API. For an
          extra fee you can add more WhatsApp Business accounts, which keep using the phone app, or
          another WhatsApp API.
        </p>
        <p>
          We are not Meta or WhatsApp. We can&apos;t promise that Meta will approve or keep your
          account, your number or your message templates.
        </p>
      </Section>

      <Section title="3. Meta's WhatsApp rules" id="meta">
        <p>
          You must follow Meta&apos;s <Out href={META.policy}>WhatsApp Business Messaging Policy</Out>{" "}
          and its <Out href={META.terms}>WhatsApp Business Platform terms</Out>. Meta can change
          them, and its own text always counts over this summary. The main rules are:
        </p>
        <List>
          <li>
            <b>Permission first.</b> Only message or call people who gave you their number and
            agreed to hear from your business on WhatsApp. When you ask, name your business and
            say what they are agreeing to. See <Out href={META.optIn}>how to get permission</Out>.
          </li>
          <li>
            <b>Stop when asked.</b> Respect every request to stop, whether it comes on WhatsApp or
            anywhere else.
          </li>
          <li>
            <b>No spam, tricks or false identity.</b> Don&apos;t mislead or surprise people, and
            don&apos;t pretend to be another business.
          </li>
          <li>
            <b>Templates and the 24-hour window.</b> You can reply freely for 24 hours after a
            customer&apos;s last message. Outside that time, only templates approved by Meta can be
            sent.
          </li>
          <li>
            <b>A person must be reachable.</b> If you use bots or AI, customers need a clear and
            quick way to reach a person.
          </li>
          <li>
            <b>Protect customer data.</b> Have a privacy policy. Don&apos;t ask for or share full
            card, bank account or ID numbers in chats, and don&apos;t pass one customer&apos;s chat
            to another.
          </li>
          <li>
            <b>No discrimination, and no offensive or sexual content.</b>
          </li>
        </List>
      </Section>

      <Section title="4. What you may not sell or promote on WhatsApp">
        <p>Meta does not allow messages about anything illegal, or about:</p>
        <List>
          <li>drugs, medicines, and medical or healthcare products</li>
          <li>alcohol and tobacco</li>
          <li>weapons and dangerous materials</li>
          <li>gambling with real money</li>
          <li>adult products or services, and dating services</li>
          <li>live animals other than livestock, endangered species, and body parts or fluids</li>
          <li>cryptocurrency, and real, virtual or fake money</li>
          <li>payday loans, person-to-person lending, debt collection and bail bonds</li>
          <li>multi-level marketing, and misleading or unfair business models</li>
        </List>
        <p>
          Meta lists a few exceptions for some countries. They count only if Meta&apos;s policy
          allows them for you and you have every licence needed. Political parties, candidates and
          campaigns can&apos;t use the platform. The full list is in{" "}
          <Out href={META.policy}>Meta&apos;s policy</Out>.
        </p>
      </Section>

      <Section title="5. Your own Meta account and Meta's charges">
        <List>
          <li>
            You connect your own Meta business account and your own number, and you stay
            responsible for them.
          </li>
          <li>
            Meta charges you directly for WhatsApp messages, with the payment method you give Meta.
            Those charges are not part of our price. See{" "}
            <Out href={META.billing}>Meta&apos;s billing terms</Out>.
          </li>
          <li>
            You allow us to use your Meta account only to run the CRM for you. You can end that
            access, and take your number elsewhere.
          </li>
        </List>
      </Section>

      <Section title="6. If the rules are broken">
        <List>
          <li>
            Meta can act on its own. It can warn you, block sending for some days, lock your
            account or remove it for good, also because many people block or report you. See{" "}
            <Out href={META.enforcement}>how Meta enforces its rules</Out>. You can ask Meta to
            review its decision. We can&apos;t reverse it.
          </li>
          <li>
            We may pause or close your account if you break these terms or Meta&apos;s rules, or if
            Meta tells us to. Unless it is urgent or we are not allowed to, we will tell you first
            and give you a chance to fix it.
          </li>
          <li>We may have to tell Meta about serious breaches.</li>
          <li>
            If you break the rules, Meta&apos;s restrictions don&apos;t entitle you to a refund from
            us, unless the law says otherwise.
          </li>
        </List>
      </Section>

      <Section title="7. Free trial, prices and payment">
        <List>
          <li>
            A free trial needs no card and doesn&apos;t include AI. Its length is shown in the CRM.
            When it ends, the CRM closes until you pay. Nothing is charged by itself.
          </li>
          <li>You pay in advance, by the month or by the year, at the prices shown in the CRM.</li>
          <li>
            If you don&apos;t renew, the CRM stays open for {GRACE_DAYS} days after your paid period
            and then closes. Paying opens it again.
          </li>
          <li>
            We may change prices. A new price counts from your next payment, and we tell you at
            least <Blank>number of days</Blank> before.
          </li>
          <li>
            Refunds: <Blank>refund rules</Blank>.
          </li>
        </List>
      </Section>

      <Section title="8. AI features">
        <List>
          <li>
            AI can make mistakes. You decide where it is used, and you are responsible for what it
            sends to your customers.
          </li>
          <li>
            AI features use credits. Monthly credits end each month. Extra credits stay until they
            are used.
          </li>
          <li>Messages the AI reads are sent to our AI provider to be processed.</li>
        </List>
      </Section>

      <Section title="9. Your data">
        <List>
          <li>
            Your chats and contacts are yours. We use them only to run the CRM for you, and we
            don&apos;t sell them.
          </li>
          <li>
            You are responsible for having the right to use your customers&apos; data, and for
            telling them how you use it.
          </li>
          <li>
            When your account closes, we keep your data for <Blank>length of time</Blank> so that
            you can come back, and then delete it. You can ask us to delete it sooner.
          </li>
        </List>
      </Section>

      <Section title="10. Our responsibility">
        <p>
          We work to keep the CRM running and safe, but we can&apos;t promise that it never stops
          or never has errors. We are not responsible for problems at Meta, WhatsApp or your
          internet provider. The most we can owe you is <Blank>limit, to be set by a lawyer</Blank>.
        </p>
      </Section>

      <Section title="11. Ending, changes and law">
        <List>
          <li>
            You can stop at any time. Your account stays open until the end of the period you paid
            for.
          </li>
          <li>
            If we change these terms in an important way, we ask you to accept the new version in
            the CRM.
          </li>
          <li>
            These terms follow the law of <Blank>country, to be confirmed by a lawyer</Blank>, and
            disputes go to <Blank>court</Blank>.
          </li>
          <li>
            Contact: <Blank>business email or phone</Blank>.
          </li>
        </List>
      </Section>
    </main>
  );
}

function Section({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-9">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-2 space-y-3 text-muted-foreground [&_b]:font-medium [&_b]:text-foreground">
        {children}
      </div>
    </section>
  );
}

function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}

/** A business fact that still has to be filled in. */
function Blank({ children }: { children: string }) {
  return (
    <mark className="rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
      [{children}]
    </mark>
  );
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-primary underline underline-offset-2"
    >
      {children}
    </a>
  );
}
