"use client";

import { useTranslations } from "next-intl";
import {
  ChevronDown,
  CircleUserRound,
  MessagesSquare,
  PanelLeftClose,
  UserRoundX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tag } from "@/types";
import {
  activeDetailCount,
  DEFAULT_INBOX_VIEW,
  INBOX_DATE_RANGES,
  INBOX_SCOPES,
  INBOX_STATUSES,
  type InboxDateRange,
  type InboxScope,
  type InboxStatus,
  type InboxView,
} from "@/lib/inbox/inbox-view";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const SCOPE_ICON = {
  all: MessagesSquare,
  mine: CircleUserRound,
  unassigned: UserRoundX,
} satisfies Record<InboxScope, unknown>;

/** Shown only when some chat is in them, so the everyday list stays short. */
const OCCASIONAL: InboxStatus[] = ["expiring", "pending"];

const NONE = "__all__";

export interface FilterOption {
  value: string;
  label: string;
}

interface InboxFilterPanelProps {
  view: InboxView;
  onChange: (patch: Partial<InboxView>) => void;
  counts: Record<InboxScope, Record<InboxStatus, number>>;
  members: FilterOption[];
  channels: FilterOption[];
  companies: string[];
  tags: Tag[];
  /** Omitted in the slide-over, which has its own close button. */
  onCollapse?: () => void;
  /** Called after a status is picked, so the slide-over can close. */
  onPicked?: () => void;
}

export function InboxFilterPanel({
  view,
  onChange,
  counts,
  members,
  channels,
  companies,
  tags,
  onCollapse,
  onPicked,
}: InboxFilterPanelProps) {
  const t = useTranslations("Inbox.conversationList");
  const details = activeDetailCount(view);

  return (
    <div className="flex h-full flex-col bg-card">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
        <h2 className="text-base font-semibold text-foreground">{t("inboxTitle")}</h2>
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            aria-label={t("hideFilters")}
            title={t("hideFilters")}
            className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <PanelLeftClose className="size-4.5" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        {INBOX_SCOPES.map((scope) => {
          const Icon = SCOPE_ICON[scope];
          const open = view.scope === scope;
          return (
            <section key={scope} className="border-b border-border">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                  if (!open) onChange({ scope, status: "all" });
                }}
                className={cn(
                  "flex h-12 w-full items-center gap-3 px-4 text-left text-sm font-medium transition-colors hover:bg-muted/60",
                  open ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <Icon className={cn("size-4.5", open && "text-primary")} aria-hidden />
                <span className="flex-1">{t(`scope.${scope}`)}</span>
                <ChevronDown
                  className={cn("size-4 text-muted-foreground", !open && "-rotate-90")}
                  aria-hidden
                />
              </button>
              {open && (
                <ul className="pb-2">
                  {INBOX_STATUSES.filter(
                    (s) =>
                      !OCCASIONAL.includes(s) || counts[scope][s] > 0 || view.status === s,
                  ).map((status) => {
                    const active = view.status === status;
                    return (
                      <li key={status}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            onChange({ status });
                            onPicked?.();
                          }}
                          className={cn(
                            "flex h-9 w-full items-center gap-2 pr-4 pl-11 text-left text-sm transition-colors",
                            active
                              ? "bg-primary-soft font-medium text-primary"
                              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                          )}
                        >
                          <span className="truncate">{t(`status.${status}`)}</span>
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums",
                              active
                                ? "bg-primary text-primary-foreground"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            {counts[scope][status]}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}

        <div className="space-y-4 px-4 pt-4">
          <Picker
            label={t("teamMember")}
            placeholder={t("anyMember")}
            value={view.memberId}
            options={members}
            onChange={(memberId) => onChange({ memberId })}
          />
          {tags.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-sm text-muted-foreground">{t("tags")}</p>
              <DropdownMenu>
                <DropdownMenuTrigger className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-input px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                  <span className="truncate">
                    {view.tagIds.length > 0
                      ? tags
                          .filter((tag) => view.tagIds.includes(tag.id))
                          .map((tag) => tag.name)
                          .join(", ")
                      : t("anyTag")}
                  </span>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-64 w-56">
                  {tags.map((tag) => (
                    <DropdownMenuCheckboxItem
                      key={tag.id}
                      checked={view.tagIds.includes(tag.id)}
                      onCheckedChange={() =>
                        onChange({
                          tagIds: view.tagIds.includes(tag.id)
                            ? view.tagIds.filter((id) => id !== tag.id)
                            : [...view.tagIds, tag.id],
                        })
                      }
                    >
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: tag.color }}
                      />
                      <span className="truncate">{tag.name}</span>
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
          <Picker
            label={t("channel")}
            placeholder={t("anyChannel")}
            value={view.channel === "all" ? null : view.channel}
            options={channels}
            onChange={(channel) => onChange({ channel: channel ?? "all" })}
          />
          <Picker
            label={t("dateRange")}
            placeholder={t("dates.all")}
            value={view.dateRange === "all" ? null : view.dateRange}
            options={INBOX_DATE_RANGES.filter((r) => r !== "all").map((r) => ({
              value: r,
              label: t(`dates.${r}`),
            }))}
            onChange={(r) => onChange({ dateRange: (r ?? "all") as InboxDateRange })}
          />
          {companies.length > 0 && (
            <Picker
              label={t("company")}
              placeholder={t("allCompanies")}
              value={view.company}
              options={companies.map((c) => ({ value: c, label: c }))}
              onChange={(company) => onChange({ company })}
            />
          )}
          {details > 0 && (
            <button
              type="button"
              onClick={() =>
                onChange({ ...DEFAULT_INBOX_VIEW, scope: view.scope, status: view.status })
              }
              className="text-sm font-medium text-primary hover:underline"
            >
              {t("clearAll")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Picker({
  label,
  placeholder,
  value,
  options,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string | null;
  options: FilterOption[];
  onChange: (value: string | null) => void;
}) {
  const items = [{ value: NONE, label: placeholder }, ...options];
  return (
    <div className="space-y-1.5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <Select
        items={items}
        value={value ?? NONE}
        onValueChange={(v) => onChange(v === NONE ? null : (v as string))}
      >
        <SelectTrigger aria-label={label} className="w-full data-[size=default]:h-10">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
