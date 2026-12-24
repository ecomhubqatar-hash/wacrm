import type { ReactNode } from 'react';
import {
  Bell,
  CheckCheck,
  MessagesSquare,
  Moon,
  Sparkles,
  UserRoundCheck,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { PlayInView } from './play-in-view';
import s from './landing.module.css';

/** Start time of one animated part, in seconds. */
const at = (seconds: number) =>
  ({ '--at': `${seconds}s` }) as React.CSSProperties;

function Bubble({
  out = false,
  time,
  delay,
  dir,
  children,
}: {
  out?: boolean;
  time: string;
  delay: number;
  dir?: 'rtl';
  children: ReactNode;
}) {
  return (
    <div className={cn(s.bubble, out && s.bubbleOut, s.pop)} style={at(delay)}>
      <span dir={dir}>{children}</span>
      <small>
        {time}
        {out && <CheckCheck className="size-4 text-[#1c9bd8]" />}
      </small>
    </div>
  );
}

function BotScene() {
  return (
    <PlayInView
      className={s.scene}
      label="A bot answers a customer at 11:40 pm: it sends the price list, asks for a size and saves the answer."
    >
      <div className={s.chat}>
        <div className={s.chatTop}>
          <i className={s.avatar}>M</i>
          <b>Maryam</b>
          <span className={s.chip}>
            <Moon className="size-3.5" /> Closed now
          </span>
        </div>
        <Bubble time="11:40 pm" delay={0.3}>
          Hi, how much is the black abaya?
        </Bubble>
        <Bubble out time="11:40 pm" delay={1.3}>
          Hello Maryam. We open at 9, and here is our price list.
          <em className={s.file}>Price list.pdf</em>
        </Bubble>
        <Bubble out time="11:40 pm" delay={2.1}>
          Which size do you need?
        </Bubble>
        <Bubble time="11:41 pm" delay={3.1}>
          M please
        </Bubble>
        <div className={cn(s.note, s.pop)} style={at(3.9)}>
          Saved for Maryam: <b>Size M</b>
        </div>
      </div>
    </PlayInView>
  );
}

function InboxScene() {
  const chats = [
    ['M', 'Maryam', 'M please', true, 0],
    ['س', 'سارة', 'متى يصل الطلب؟', false, 2],
    ['K', 'Khalid', 'Price for 50 pieces?', false, 1],
    ['O', 'Omar', 'Thanks, see you Sunday', false, 0],
  ] as const;
  return (
    <PlayInView
      className={s.scene}
      label="The shared inbox: Noor takes Maryam's chat, and the rest of the team sees it is hers."
    >
      <div className={s.window}>
        <div className={s.windowTop}>
          <MessagesSquare className="size-4" /> All chats
        </div>
        {chats.map(([letter, name, text, mine, unread], i) => (
          <div
            key={name}
            className={cn(s.row, s.pop, mine && s.rowMine)}
            style={at(0.2 + i * 0.12)}
          >
            <i className={s.avatar}>{letter}</i>
            <span className={s.rowText}>
              <b dir="auto">{name}</b>
              <span dir="auto">{text}</span>
            </span>
            {mine ? (
              <span
                className={cn(s.chip, s.chipGreen, s.stamp)}
                style={at(1.4)}
              >
                <UserRoundCheck className="size-3.5" /> Noor
              </span>
            ) : (
              unread > 0 && <span className={s.unread}>{unread}</span>
            )}
          </div>
        ))}
        <div
          className={cn(s.bubble, s.bubbleOut, s.pop, s.reply)}
          style={at(2.3)}
        >
          <span>Good morning Maryam, size M is ready for you.</span>
          <small>
            9:02 am · Noor <CheckCheck className="size-4 text-[#1c9bd8]" />
          </small>
        </div>
      </div>
    </PlayInView>
  );
}

function DealsScene() {
  const columns = [
    ['New lead', ['Khalid', '50 pieces']],
    ['Proposal sent', ['Sara', 'Gift boxes']],
    ['Won', ['Omar', 'Repeat order']],
  ] as const;
  return (
    <PlayInView
      className={s.scene}
      label="Maryam's deal moves across the board from New lead to Won."
    >
      <div className={cn(s.window, s.board)}>
        {columns.map(([stage, [name, what]], i) => (
          <div key={stage} className={s.column}>
            <span className={s.stage}>{stage}</span>
            {i === 0 && (
              <div className={cn(s.deal, s.dealMoving)}>
                <b>Maryam</b>
                <span>Black abaya, M</span>
              </div>
            )}
            {i > 0 && <div className={s.slot} />}
            <div className={s.deal}>
              <b>{name}</b>
              <span>{what}</span>
            </div>
          </div>
        ))}
      </div>
    </PlayInView>
  );
}

const DOT_COLUMNS = 24;
const DOT_ROWS = 11;

function BroadcastScene() {
  return (
    <PlayInView
      className={s.scene}
      label="One message goes out to a whole list. Each customer is a dot that changes colour when the message is delivered and read."
    >
      <div className={s.cast}>
        <div
          className={cn(s.bubble, s.bubbleOut, s.pop, s.castMessage)}
          style={at(0.2)}
        >
          <span>
            Hello Maryam, the winter collection is in the shop from Thursday.
          </span>
          <em className={s.file}>See the collection</em>
        </div>
        <div className={s.dots}>
          {Array.from({ length: DOT_COLUMNS * DOT_ROWS }, (_, i) => {
            const x = i % DOT_COLUMNS;
            const y = Math.floor(i / DOT_COLUMNS);
            const away = Math.hypot(x - DOT_COLUMNS / 2, (y + 1) * 1.2) / 14;
            // A fixed scatter, so server and browser draw the same picture.
            const scatter = ((x * 37 + y * 61 + x * y * 13) % 29) / 29;
            return (
              <i
                key={i}
                className={scatter < 0.72 ? s.dotRead : undefined}
                style={
                  {
                    '--at': `${(0.7 + away * 1.1).toFixed(2)}s`,
                    '--read': `${(2.2 + scatter * 2.8).toFixed(2)}s`,
                  } as React.CSSProperties
                }
              />
            );
          })}
        </div>
        <div className={s.legend}>
          <span>
            <i className={s.legendDelivered} /> Delivered
          </span>
          <span>
            <i className={s.legendRead} /> Read
          </span>
        </div>
      </div>
    </PlayInView>
  );
}

function SupervisionScene() {
  return (
    <PlayInView
      className={s.scene}
      label="A rule written in plain words finds an unhappy customer and alerts the manager."
    >
      <div className={s.chat}>
        <div className={cn(s.rule, s.pop)} style={at(0.2)}>
          <span>
            <Sparkles className="size-4" /> Your rule
          </span>
          Tell the manager when a customer is unhappy about a delivery.
        </div>
        <Bubble time="4:15 pm" delay={1.1}>
          It&apos;s been four days and nobody called me. Please cancel it.
        </Bubble>
        <div className={cn(s.alert, s.drop)} style={at(2.2)}>
          <Bell className="size-5 shrink-0" />
          <span>
            <b>Hassan needs you</b>
            Unhappy about a late delivery
          </span>
        </div>
      </div>
    </PlayInView>
  );
}

const STEPS: {
  tone: string;
  title: string;
  body: string;
  note?: string;
  scene: ReactNode;
}[] = [
  {
    tone: s.toneNight,
    title: 'She writes at 11:40 pm. Your bot answers.',
    body: 'Build bots by dragging steps into place. They send price lists, ask questions, save the answers and know when you are closed.',
    scene: <BotScene />,
  },
  {
    tone: s.toneMint,
    title: 'In the morning, Noor takes the chat.',
    body: 'Everyone sees the same inbox and who is answering whom. Noor reads what Maryam told the bot, so she never has to ask twice.',
    scene: <InboxScene />,
  },
  {
    tone: s.toneWhite,
    title: 'The sale moves until it’s won.',
    body: 'Each deal sits on a board with its value, its owner and the chat it came from. You see what is stuck and what is about to close.',
    scene: <DealsScene />,
  },
  {
    tone: s.toneSand,
    title: 'New stock arrives. Tell the whole list.',
    body: 'Send one approved WhatsApp message to hundreds of customers by name, then see who received it, read it and replied.',
    scene: <BroadcastScene />,
  },
  {
    tone: s.toneNight,
    title: 'When a chat goes wrong, your manager knows.',
    body: 'Write a rule in your own words. AI Supervision reads the chats and alerts you, hands the chat over or adds a tag.',
    note: 'AI opens with a paid plan.',
    scene: <SupervisionScene />,
  },
];

/** One customer's story. The panels stack over each other while scrolling. */
export function Story() {
  return (
    <div className={s.stack}>
      {STEPS.map((step) => (
        <article key={step.title} className={cn(s.panel, step.tone)}>
          <div className={s.panelText}>
            <h3 className={s.display}>{step.title}</h3>
            <p>{step.body}</p>
            {step.note && <p className={s.panelNote}>{step.note}</p>}
          </div>
          {step.scene}
        </article>
      ))}
    </div>
  );
}
