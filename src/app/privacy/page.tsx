import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy · EcomHub CRM",
};

const UPDATED = "24 December 2026";
const CONTACT = "+974 3090 2881 (WhatsApp)";

/**
 * Public privacy policy, required by Meta to publish the WhatsApp app.
 * Also covers data deletion so the same URL can be used for Meta's
 * "User data deletion" field (#deletion).
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-[15px] leading-relaxed text-foreground">
      <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
      <p className="mt-2 text-sm text-muted-foreground">Last updated: {UPDATED}</p>

      <Section title="Who we are">
        EcomHub CRM is the customer messaging tool used by EcomHub, an online
        store based in Qatar, to talk with its customers on WhatsApp, Facebook Messenger and
        Instagram, using Meta&apos;s official business messaging platforms.
      </Section>

      <Section title="What we collect">
        When you message us on WhatsApp we receive your WhatsApp name, phone
        number, the messages and files you send, and delivery status
        information. When you message our Facebook Page or Instagram
        account we receive your public profile name, profile picture,
        Instagram username, and the messages and files you send. We may
        also keep notes about your orders so our team
        can help you.
      </Section>

      <Section title="How we use it">
        Only to reply to you, handle your orders and support requests, and,
        if you have agreed, send you order updates or offers. We do not sell
        your data or share it with advertisers.
      </Section>

      <Section title="Where it is stored">
        Your data is stored in our own secure database (Supabase) and
        processed by Meta to deliver WhatsApp, Messenger and Instagram
        messages. We may also use an AI service to read messages, so that we
        can answer faster and pass urgent chats to the right person. Access
        is limited to our team.
      </Section>

      <Section title="How long we keep it">
        We keep conversations for as long as needed to serve you, and delete
        them when they are no longer needed or when you ask us to.
      </Section>

      <Section title="Deleting your data" id="deletion">
        To have your data deleted, send us a message on WhatsApp, Messenger
        or Instagram saying
        &quot;delete my data&quot; (on WhatsApp: {CONTACT}). We will delete your contact
        details and conversation history within 30 days and confirm when it
        is done. You can also reply STOP at any time to stop receiving
        messages from us.
      </Section>

      <Section title="Contact">Questions about this policy: {CONTACT}.</Section>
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
    <section id={id} className="mt-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-muted-foreground">{children}</p>
    </section>
  );
}
