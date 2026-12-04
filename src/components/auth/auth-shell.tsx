import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Check, CheckCheck, MessageCircle, Package, Search } from "lucide-react";

/**
 * Frame for the signed-out pages (login, signup, forgot / reset password).
 * Left (desktop only): a calm product preview — a small inbox mock where a
 * conversation plays out with subtle motion. Decorative, so it is hidden
 * from assistive tech. Right: the page's own form.
 */
export async function AuthShell({ children }: { children: ReactNode }) {
  const t = await getTranslations("AuthShell");

  const chats = [
    { name: t("chat1"), preview: t("msgCustomer"), time: "10:42", unread: 2, tone: "amber", active: true },
    { name: t("chat2"), preview: t("chat2Preview"), time: "10:15", unread: 0, tone: "sky" },
    { name: t("chat3"), preview: t("chat3Preview"), time: "09:58", unread: 0, tone: "rose" },
    { name: t("chat4"), preview: t("chat4Preview"), time: t("yesterday"), unread: 0, tone: "violet" },
  ] as const;

  const points = [t("point1"), t("point2"), t("point3")];

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[1.15fr_1fr]">
      {/* Product panel — desktop */}
      <aside className="hidden border-r border-border bg-muted/50 lg:flex lg:flex-col lg:justify-center lg:gap-8 lg:p-10 xl:p-14">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <span className="text-base font-semibold tracking-tight text-foreground">
            {t("brand")}
          </span>
        </div>

        <div className="max-w-lg">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-foreground [text-wrap:balance]">
            {t("headline")}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            {t("subheadline")}
          </p>
        </div>

        {/* Inbox mock */}
        <div
          aria-hidden="true"
          className="flex max-h-[420px] min-h-[340px] max-w-2xl flex-1 overflow-hidden rounded-xl border border-border bg-card shadow-sm"
        >
          {/* Chat list */}
          <div className="hidden w-60 shrink-0 flex-col border-r border-border xl:flex">
            <div className="flex items-center gap-1.5 border-b border-border px-3 py-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-border" />
              <span className="h-2.5 w-2.5 rounded-full bg-border" />
              <span className="h-2.5 w-2.5 rounded-full bg-border" />
              <span className="ml-2 text-xs font-medium text-muted-foreground">
                {t("inboxLabel")}
              </span>
            </div>
            <div className="p-2.5">
              <div className="flex items-center gap-2 rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
                <Search className="h-3.5 w-3.5" />
                {t("searchLabel")}
              </div>
            </div>
            <ul className="flex flex-col px-1.5">
              {chats.map((c) => (
                <li
                  key={c.name}
                  className={`flex items-center gap-2.5 rounded-md px-2 py-2 ${
                    "active" in c && c.active ? "bg-primary-soft" : ""
                  }`}
                >
                  <Avatar name={c.name} tone={c.tone} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {c.name}
                      </span>
                      <span
                        className={`shrink-0 text-[10px] ${
                          c.unread ? "font-medium text-primary" : "text-muted-foreground"
                        }`}
                      >
                        {c.time}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-muted-foreground">
                        {c.preview}
                      </span>
                      {c.unread > 0 && (
                        <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                          {c.unread}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Open conversation */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-2.5 border-b border-border px-4 py-2.5">
              <Avatar name={t("chat1")} tone="amber" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-foreground">
                  {t("chat1")}
                </p>
                <p className="text-[11px] text-muted-foreground">+974 •••• 4417</p>
              </div>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                {t("tagLead")}
              </span>
            </div>

            <div className="flex flex-1 flex-col justify-end gap-2.5 bg-[color-mix(in_oklab,var(--muted)_55%,var(--card))] px-4 py-4">
              <div className="chat-in">
                <Bubble side="in" time="10:41">
                  {t("msgCustomer")}
                </Bubble>
              </div>

              <div className="grid">
                <div className="chat-typing col-start-1 row-start-1 self-end justify-self-end">
                  <span className="flex items-center gap-1 rounded-lg rounded-br-sm bg-[color-mix(in_oklab,var(--primary)_16%,var(--card))] px-3 py-2.5">
                    <span className="typing-dot h-1.5 w-1.5 rounded-full bg-foreground/50" />
                    <span className="typing-dot h-1.5 w-1.5 rounded-full bg-foreground/50" />
                    <span className="typing-dot h-1.5 w-1.5 rounded-full bg-foreground/50" />
                  </span>
                </div>
                <div className="chat-reply col-start-1 row-start-1">
                  <Bubble side="out" time="10:42">
                    {t("msgAgent")}
                  </Bubble>
                </div>
              </div>

              <div className="chat-later flex justify-end">
                <div className="flex w-72 items-center gap-3 rounded-lg rounded-br-sm border border-border bg-card px-3 py-2.5 shadow-xs">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <Package className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-foreground">
                      {t("orderTitle")}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {t("orderMeta")}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {points.map((p) => (
            <li key={p} className="flex items-center gap-1.5">
              <Check className="h-4 w-4 text-primary" aria-hidden="true" />
              {p}
            </li>
          ))}
        </ul>
      </aside>

      {/* Form side */}
      <main className="flex flex-col px-4 py-8 sm:px-8">
        {/* Compact brand header — mobile / tablet */}
        <div className="mx-auto flex w-full max-w-md items-center gap-2.5 lg:hidden">
          <BrandMark />
          <span className="text-base font-semibold tracking-tight text-foreground">
            {t("brand")}
          </span>
        </div>

        <div className="page-enter flex flex-1 items-center justify-center py-8">
          {children}
        </div>

        <p className="mx-auto w-full max-w-md text-center text-xs text-muted-foreground">
          {t("footer")}
        </p>
      </main>
    </div>
  );
}

function BrandMark() {
  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"
    >
      <MessageCircle className="h-4 w-4" />
    </span>
  );
}

const toneClass = {
  amber: "bg-amber-100 text-amber-800",
  sky: "bg-sky-100 text-sky-800",
  rose: "bg-rose-100 text-rose-800",
  violet: "bg-violet-100 text-violet-800",
} as const;

function Avatar({ name, tone }: { name: string; tone: keyof typeof toneClass }) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${toneClass[tone]}`}
    >
      {initials}
    </span>
  );
}

function Bubble({
  side,
  time,
  children,
}: {
  side: "in" | "out";
  time: string;
  children: ReactNode;
}) {
  const out = side === "out";
  return (
    <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <p
        className={`max-w-[80%] rounded-lg px-3 py-2 text-[13px] leading-snug text-foreground shadow-xs ${
          out
            ? "rounded-br-sm bg-[color-mix(in_oklab,var(--primary)_16%,var(--card))]"
            : "rounded-bl-sm bg-card"
        }`}
      >
        {children}
        <span className="ml-2 inline-flex translate-y-0.5 items-center gap-0.5 text-[10px] text-muted-foreground">
          {time}
          {out && <CheckCheck className="h-3.5 w-3.5 text-sky-500" />}
        </span>
      </p>
    </div>
  );
}
