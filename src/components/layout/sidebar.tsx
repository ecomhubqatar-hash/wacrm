"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useMetaCard } from "@/hooks/use-meta-card";
import { useTotalUnread } from "@/hooks/use-total-unread";
import {
  Bot,
  Building2,
  Check,
  ChevronDown,
  CircleDollarSign,
  CreditCard,
  Crown,
  Home,
  LogOut,
  MessagesSquare,
  Send,
  Settings,
  ScanEye,
  Shield,
  User,
  UserCog,
  X,
  Zap,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";

// Per-role chip metadata used in the sidebar's account strip + the
// Members tab roster. Keeping this near both consumers in a single
// place avoids drift between the two surfaces — when a designer
// wants to recolour "agent" rows, this is the one diff.
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    // Amber: scarce, immutable, "the boss" — gets visual emphasis.
    className:
      "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    // Primary-tinted: significant but not as scarce as owner.
    className:
      "border-primary/40 bg-primary/10 text-primary",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    // Neutral slate: the operational default.
    className:
      "border-border bg-muted text-foreground",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    // Muted slate: read-only role; visually quieter than agent.
    className:
      "border-border bg-card text-muted-foreground",
  },
};
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavLink {
  href: string;
  labelKey: string;
  /** The AI pages: shown with an icon, so they stand out from the rest. */
  highlight?: typeof Home;
}

interface NavEntry extends NavLink {
  icon: typeof Home;
  /** Sub-pages. The entry then opens and closes instead of navigating. */
  children?: NavLink[];
}

const NAV: NavEntry[] = [
  { href: "/dashboard", labelKey: "home", icon: Home },
  { href: "/inbox", labelKey: "chats", icon: MessagesSquare },
  {
    href: "/contacts",
    labelKey: "campaigns",
    icon: Send,
    children: [
      { href: "/contacts", labelKey: "customers" },
      { href: "/settings?tab=templates", labelKey: "templates" },
      { href: "/broadcasts/lists", labelKey: "broadcastLists" },
      { href: "/broadcasts", labelKey: "broadcasts" },
    ],
  },
  {
    href: "/flows",
    labelKey: "automate",
    icon: Zap,
    children: [
      { href: "/flows", labelKey: "botStudio" },
      { href: "/automations", labelKey: "automations" },
      { href: "/agents", labelKey: "aiAgents", highlight: Bot },
      { href: "/rules", labelKey: "rules", highlight: ScanEye },
    ],
  },
  { href: "/pipelines", labelKey: "deals", icon: CircleDollarSign },
  { href: "/settings", labelKey: "settings", icon: Settings },
];

// Only for the people who run this install (platform_admins).
const CLIENTS_ENTRY: NavEntry = { href: "/clients", labelKey: "clients", icon: Building2 };

interface SidebarProps {
  /** Controlled on mobile by the Header's hamburger button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
}

/** Text that only shows while the desktop rail is widened. */
const WIDE_ONLY =
  "transition-opacity lg:opacity-0 lg:group-hover/nav:opacity-100 lg:group-has-focus-visible/nav:opacity-100 lg:group-has-data-popup-open/nav:opacity-100";

export function Sidebar({ open = false, onClose }: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { profile, profileLoading, account, accountRole, signOut } = useAuth();
  // Only surface the account-name strip when it actually carries
  // information. A solo user's personal account is named after them
  // (the 017 signup trigger seeds it from `full_name`), so showing it
  // here would just duplicate the user name in the footer below. Once
  // the account is renamed or the user joins a shared account, the
  // name diverges and the strip becomes meaningful — that's the signal
  // we gate on. Wait for the profile fetch to settle first, otherwise
  // the strip flashes in once the row resolves (a layout jump).
  const showAccountStrip =
    !profileLoading &&
    !!account?.name &&
    account.name !== profile?.full_name;

  // Close the drawer when route changes — users opened it to navigate,
  // so once they pick a destination the drawer should get out of the way.
  useEffect(() => {
    onClose?.();
    // Only pathname drives this — onClose identity doesn't need to re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Lock body scroll and allow Escape to close while the drawer is open on
  // mobile. No-ops on desktop because the sidebar isn't positioned there.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop — only exists on mobile and only when open. Clicking
          it closes the drawer. Hidden from lg+ since the sidebar is
          part of the main flex row there. */}
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-background/70 backdrop-blur-sm transition-opacity lg:hidden",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      {/* Desktop: the page keeps a 64px rail; the menu itself floats over
          the content and widens on hover or keyboard focus, so opening it
          never pushes the page around. */}
      <div className="hidden w-16 shrink-0 lg:block" aria-hidden />
      <aside
        className={cn(
          "group/nav fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-sidebar-border bg-sidebar",
          "transition-transform duration-200 ease-out",
          open ? "translate-x-0" : "-translate-x-full",
          "lg:top-14 lg:w-16 lg:translate-x-0 lg:overflow-hidden lg:transition-[width] lg:duration-150",
          "lg:hover:w-60 lg:hover:shadow-lg lg:has-focus-visible:w-60 lg:has-focus-visible:shadow-lg",
          "lg:has-data-popup-open:w-60",
        )}
        aria-label={t("primaryNav")}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-3">
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-sidebar-border bg-card text-sm font-semibold text-primary">
              {(account?.name ?? profile?.full_name ?? "E").charAt(0).toUpperCase()}
            </span>
            <span className={cn("truncate text-sm font-semibold text-foreground", WIDE_ONLY)}>
              {showAccountStrip ? account?.name : t("title")}
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeMenu")}
            className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-x-hidden overflow-y-auto p-3">
          {/* useSearchParams (Templates lives at /settings?tab=templates)
              needs a boundary for static prerendering. */}
          <Suspense fallback={null}>
            <NavList pathname={pathname} userId={profile?.id} onNavigate={onClose} />
          </Suspense>
        </nav>

        <MetaCardButton onNavigate={onClose} />

        <div className="shrink-0 border-t border-sidebar-border p-3">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t("accountMenu")}
              className="flex w-full items-center gap-3 rounded-lg p-1 text-left transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Avatar className="size-8 shrink-0">
                {profile?.avatar_url ? (
                  <AvatarImage
                    src={profile.avatar_url}
                    alt={profile.full_name ?? t("defaultAvatar")}
                  />
                ) : null}
                <AvatarFallback className="bg-primary/10 text-sm font-medium text-primary">
                  {profile?.full_name?.charAt(0)?.toUpperCase() ??
                    profile?.email?.charAt(0)?.toUpperCase() ??
                    "U"}
                </AvatarFallback>
              </Avatar>
              <div className={cn("min-w-0 flex-1", WIDE_ONLY)}>
                <p className="truncate text-sm font-medium text-foreground">
                  {profile?.full_name ?? t("defaultUser")}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {profile?.email ?? ""}
                </p>
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              side="top"
              sideOffset={6}
              className="min-w-56 bg-popover text-popover-foreground ring-border"
            >
              {accountRole ? <RoleRow role={accountRole} label={t(ROLE_CHIP[accountRole].labelKey)} /> : null}
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=profile"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <User className="size-4" />
                {t("menuProfile")}
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <Settings className="size-4" />
                {t("menuSettings")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem
                onClick={signOut}
                className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
              >
                <LogOut className="size-4" />
                {t("menuSignOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
    </>
  );
}

/**
 * Opens Meta's WhatsApp Manager, where the business adds its own card for
 * Meta's message fees. The CRM never handles the card.
 */
function MetaCardButton({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("MetaCard");
  const { status, href, onOpen } = useMetaCard();
  if (!status || status.state === "not_connected") return null;
  const added = status.state === "added";

  return (
    <div className="shrink-0 px-3 pb-3">
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={() => {
          onOpen();
          onNavigate?.();
        }}
        className="flex h-10 w-full items-center gap-3 rounded-lg border border-sidebar-border bg-card px-[9px] text-sm font-medium whitespace-nowrap text-foreground transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="relative shrink-0">
          <CreditCard className="size-5 text-muted-foreground" aria-hidden />
          {status.state === "missing" && (
            <span
              aria-hidden
              className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-card bg-amber-500"
            />
          )}
        </span>
        {added ? (
          <span className={cn("flex min-w-0 flex-1 items-center justify-between gap-2", WIDE_ONLY)}>
            {t("fees")}
            <span className="flex items-center gap-1 text-xs text-primary">
              <Check className="size-3.5" aria-hidden />
              {t("added")}
            </span>
          </span>
        ) : (
          <span className={cn("truncate", WIDE_ONLY)}>{t("add")}</span>
        )}
      </a>
    </div>
  );
}

function RoleRow({ role, label }: { role: AccountRole; label: string }) {
  const { icon: Icon, className } = ROLE_CHIP[role];
  return (
    <div className="px-2 py-1.5">
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
          className,
        )}
      >
        <Icon className="size-3" />
        {label}
      </span>
    </div>
  );
}

function NavList({
  pathname,
  userId,
  onNavigate,
}: {
  pathname: string;
  userId?: string;
  onNavigate?: () => void;
}) {
  const t = useTranslations("Sidebar");
  const tab = useSearchParams().get("tab");
  const totalUnread = useTotalUnread();

  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetch("/api/platform/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setIsPlatformAdmin(data?.is_platform_admin === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId]);
  // Settings stays last.
  const entries = isPlatformAdmin ? [...NAV.slice(0, -1), CLIENTS_ENTRY, ...NAV.slice(-1)] : NAV;

  const onTemplates = pathname.startsWith("/settings") && tab === "templates";
  const isActive = (href: string) => {
    if (href === "/settings?tab=templates") return onTemplates;
    if (href === "/broadcasts" && pathname.startsWith("/broadcasts/lists")) return false;
    if (href === "/settings") return pathname.startsWith(href) && !onTemplates;
    return pathname === href || pathname.startsWith(`${href}/`);
  };
  const activeGroup =
    NAV.find((e) => e.children?.some((c) => isActive(c.href)))?.labelKey ?? null;

  // The group you are in starts open; opening another closes it.
  const [opened, setOpened] = useState<string | null>(activeGroup);
  const [lastActive, setLastActive] = useState(activeGroup);
  if (activeGroup !== lastActive) {
    setLastActive(activeGroup);
    if (activeGroup) setOpened(activeGroup);
  }

  const row =
    "relative flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
  const idle = "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground";

  return (
    <ul className="flex flex-col gap-1">
      {entries.map((entry) => {
        const Icon = entry.icon;
        if (!entry.children) {
          const active = isActive(entry.href);
          return (
            <li key={entry.labelKey}>
              <Link
                href={entry.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(row, active ? "bg-primary-soft text-primary" : idle)}
              >
                <span className="relative">
                  <Icon className="size-5" aria-hidden />
                  {entry.href === "/inbox" && totalUnread > 0 && (
                    <span
                      role="status"
                      aria-label={t("unreadConversations", { count: totalUnread })}
                      className="absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
                    >
                      {totalUnread > 99 ? "99+" : totalUnread}
                    </span>
                  )}
                </span>
                <span className={cn("truncate", WIDE_ONLY)}>{t(entry.labelKey)}</span>
              </Link>
            </li>
          );
        }
        const expanded = opened === entry.labelKey;
        const inside = activeGroup === entry.labelKey;
        const highlighted = entry.children.some((c) => c.highlight);
        return (
          <li key={entry.labelKey}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setOpened(expanded ? null : entry.labelKey)}
              className={cn(row, inside ? "bg-primary-soft text-primary" : idle)}
            >
              <span className="relative shrink-0">
                <Icon
                  className={cn("size-5", highlighted && "text-primary")}
                  aria-hidden
                />
                {highlighted && (
                  <span
                    aria-hidden
                    className="absolute -top-2 -right-2.5 rounded bg-primary px-0.5 text-[9px] leading-3 font-semibold text-primary-foreground"
                  >
                    {t("aiBadge")}
                  </span>
                )}
              </span>
              <span className={cn("flex-1 truncate", WIDE_ONLY)}>{t(entry.labelKey)}</span>
              <ChevronDown
                aria-hidden
                className={cn("size-4 shrink-0", WIDE_ONLY, !expanded && "-rotate-90")}
              />
            </button>
            {expanded && (
              // Taken out of the layout while the rail is narrow, so the
              // icons below don't sit under an invisible gap.
              <ul className="mt-1 flex flex-col gap-0.5 lg:hidden lg:group-hover/nav:flex lg:group-has-focus-visible/nav:flex">
                {entry.children.map((c) => {
                  const active = isActive(c.href);
                  const Highlight = c.highlight;
                  return (
                    <li key={c.href}>
                      <Link
                        href={c.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex h-9 items-center gap-2 rounded-lg pr-2 pl-10.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                          active ? "font-medium text-primary" : idle,
                          Highlight && !active && "font-medium text-foreground",
                        )}
                      >
                        {Highlight && <Highlight className="size-4 text-primary" aria-hidden />}
                        {t(c.labelKey)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
