/**
 * The words on the public page. English only, like /privacy.
 * Prices are not here: they come from the Clients page (see prices.ts).
 */

export const CONTACT = {
  phone: '+974 3090 2881',
  phoneDigits: '97430902881',
  address: [
    'World Wide Commercial Building',
    'Al Hilal, D-Ring Rd',
    'Doha, Qatar',
  ],
};

export const whatsappLink = (text: string) =>
  `https://wa.me/${CONTACT.phoneDigits}?text=${encodeURIComponent(text)}`;

export const mapLink = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
  CONTACT.address.join(', ')
)}`;

/** Everything the CRM does. Only list what is really in the app. */
export const DETAILS: { title: string; items: string[] }[] = [
  {
    title: 'WhatsApp numbers',
    items: [
      'Runs on the official WhatsApp Business API',
      'Several numbers in one inbox, each with its own label',
      'Extra numbers can stay in use in the WhatsApp Business phone app',
      'Number status, quality and daily limit on one screen',
      'Edit your WhatsApp business profile and photo',
      'Choose who on your team sees the chats of each number',
    ],
  },
  {
    title: 'Shared inbox',
    items: [
      'Filters for unread, awaiting reply, open, pending and closed',
      'Give a chat to a team member, or take it yourself',
      'Photos, videos, documents and voice notes',
      'Quick replies, buttons, lists and message templates',
      'Private notes, tags and deals beside every chat',
      'A timer for the 24 hours WhatsApp gives you to reply freely',
      'Desktop alerts for new messages',
    ],
  },
  {
    title: 'Customers',
    items: [
      'Customers are saved when they first write',
      'Import from a CSV file',
      'Tags that work as customer groups',
      'Your own extra fields',
      'Warns you about repeated numbers',
    ],
  },
  {
    title: 'Broadcasts',
    items: [
      'Send approved WhatsApp templates to a list, a tag or everyone',
      'Import lists from Excel or CSV, or paste numbers',
      'Create templates and send them to Meta for approval',
      'Put each customer’s name and details in the message',
      'See who received, read and replied',
      'Customers who opt out are left out',
    ],
  },
  {
    title: 'Bots and automations',
    items: [
      'Drag-and-drop bot builder',
      'Start on a keyword, a first message, an ad, a new customer or a closed chat',
      'Ask questions and save the answers',
      'Different answers inside and outside working hours',
      'Wait minutes, hours or days before the next step',
      'Give the chat to a person at any step',
      'Start a bot from your online store with a webhook',
    ],
  },
  {
    title: 'Sales',
    items: [
      'Deals on a board you arrange into your own stages',
      'Deals linked to the customer and the chat',
      'Value, owner and expected closing date',
      'Win rate and average time to win',
      'Riyals, other Gulf currencies, rupees, dollars and more',
    ],
  },
  {
    title: 'Reports',
    items: [
      'Who is waiting for a reply, longest wait first',
      'Usual time to a first reply, for the team and each person',
      'Busiest days and hours',
      'Broadcast results and deals won',
    ],
  },
  {
    title: 'Team and security',
    items: [
      'Invite your team with a link, at no charge per person',
      'Four roles: owner, admin, agent and viewer',
      'A login code by email, plus an authenticator app if you want it',
      'Activity log, kept for one year',
      'See your devices and sign out of all of them',
    ],
  },
  {
    title: 'Connect your other systems',
    items: [
      'Link your website, online shop or other software',
      'Your shop can send an order update on WhatsApp by itself',
      'New messages and new chats can show up in your other software',
      'You choose what each link may do, and you can switch it off any time',
      'Setting it up may need a developer',
    ],
  },
];

export type Period = 'yearly' | 'monthly';

/** Every price leads here. Sign-up may read `plan` to remember the choice. */
export const signupHref = (period: Period = 'yearly') =>
  `/signup?plan=${period}`;

/** Meta's own page with its fees for each country. */
export const META_FEES_URL =
  'https://whatsappbusiness.com/products/platform-pricing/';

/** What Meta charges, checked in its price documents in December 2026. */
export const META_FEES = [
  {
    when: 'You send a broadcast',
    fee: 'Meta charges for each message delivered',
  },
  {
    when: 'You open a new chat, or write more than 24 hours after the customer’s last message',
    fee: 'Meta charges for each message delivered',
  },
  {
    when: 'You reply within 24 hours of the customer’s last message',
    fee: 'The first 1,000 replies a month on each number are free, then Meta charges for each one',
  },
  { when: 'A customer writes to you', fee: 'Free' },
];

/** The main button. The owner can switch the free days off. */
export const startLabel = (trialDays: number) =>
  trialDays > 0 ? `Start ${trialDays} free days` : 'Create your account';

const TRIAL_QUESTIONS = (trialDays: number) => [
  {
    q: `What can I do in the ${trialDays} free days?`,
    a: 'Look around the whole platform and try it with your team. The AI agent and AI Supervision are not part of the free days. They open when you pay.',
  },
  {
    q: 'What happens after that?',
    a: 'Your account closes and shows the prices. Choose how you want to pay and it opens again with everything you set up. We have no card of yours, so nothing is charged by itself.',
  },
];

const QUESTIONS = [
  {
    q: 'Is this a general CRM?',
    a: 'No. It is a WhatsApp API platform for answering customers, sending broadcasts and running bots. It keeps your WhatsApp customers, tags and deals beside the chats. If your company already uses a CRM, you can keep it.',
  },
  {
    q: 'Do I need a new WhatsApp number?',
    a: 'Your main number runs only on our platform, so it can’t also be active in the WhatsApp phone app. Use a new number, or remove WhatsApp from the one you have. Extra numbers can keep working in the WhatsApp Business app.',
  },
  {
    q: 'Does it work with Instagram and Facebook?',
    a: 'Not for new clients yet. The inbox for Instagram and Messenger is built, and it opens once Meta approves it.',
  },
];

export const questions = (trialDays: number): { q: string; a: string }[] =>
  trialDays > 0 ? [...TRIAL_QUESTIONS(trialDays), ...QUESTIONS] : QUESTIONS;
