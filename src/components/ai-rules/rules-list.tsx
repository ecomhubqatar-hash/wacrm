"use client";

import { useState } from "react";
import { Ellipsis, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MAX_RULES,
  RULE_STATUSES,
  type AiRule,
  type AlertContact, AlertSettings,
  type RuleDraft,
  type RuleStatus,
} from "@/lib/ai-rules/types";
import { useActionText } from "./action-text";
import { request } from "./request";
import { RuleDialog } from "./rule-dialog";
import type { ReadyInfo } from "./rules-page";

/** Ready-made rules. Their texts are under AiRules.starters. */
const STARTERS: { key: string; actions: RuleDraft["actions"] }[] = [
  { key: "angry", actions: [{ type: "assign", to: "manager" }, { type: "notify", to: "manager" }, { type: "pause_ai" }] },
  { key: "person", actions: [{ type: "assign", to: "manager" }, { type: "pause_ai" }] },
  { key: "buy", actions: [{ type: "notify", to: "manager" }] },
];

export function RulesList({
  info,
  onChange,
  onSaveSettings,
  onContactAdded,
}: {
  info: ReadyInfo;
  onChange: (info: ReadyInfo) => void;
  onSaveSettings: (settings: AlertSettings) => Promise<boolean>;
  onContactAdded: (contact: AlertContact) => void;
}) {
  const t = useTranslations("AiRules");
  const actionText = useActionText(info);
  const [editing, setEditing] = useState<{ rule?: AiRule; start?: RuleDraft } | null>(null);
  const [deleting, setDeleting] = useState<AiRule | null>(null);
  const { rules, can_edit: canEdit } = info;
  const statuses = RULE_STATUSES.map((value) => ({ value, label: t(`status.${value}`) }));

  const put = (rule: AiRule) =>
    onChange({
      ...info,
      rules: rules.some((r) => r.id === rule.id)
        ? rules.map((r) => (r.id === rule.id ? rule : r))
        : [...rules, rule],
    });

  async function setStatus(rule: AiRule, status: RuleStatus) {
    try {
      put((await request<{ rule: AiRule }>(`/${rule.id}`, "PATCH", { status })).rule);
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("saveFailed"));
    }
  }

  async function remove(rule: AiRule) {
    setDeleting(null);
    try {
      await request(`/${rule.id}`, "DELETE");
      onChange({ ...info, rules: rules.filter((r) => r.id !== rule.id) });
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("saveFailed"));
    }
  }

  const starters = STARTERS.map(({ key, actions }) => ({
    key,
    draft: { name: t(`starters.${key}.name`), when_text: t(`starters.${key}.when`), actions },
  })).filter(({ draft }) => !rules.some((r) => r.name === draft.name));

  return (
    <>
      {rules.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {rules.map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-start gap-3 p-4">
              <div className="min-w-0 flex-1 basis-72">
                <h2 className="font-medium text-foreground">{rule.name}</h2>
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">{t("when")}</dt>
                  <dd className="text-foreground">{rule.when_text}</dd>
                  <dt className="text-muted-foreground">{t("do")}</dt>
                  <dd className="text-foreground">{rule.actions.map(actionText).join(", ")}</dd>
                </dl>
              </div>
              <Select
                items={statuses}
                value={rule.status}
                onValueChange={(value) => void setStatus(rule, value as RuleStatus)}
                disabled={!canEdit}
              >
                <SelectTrigger className="w-44" aria-label={t("statusOf", { name: rule.name })}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statuses.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button variant="ghost" size="icon" aria-label={t("more", { name: rule.name })} />
                    }
                  >
                    <Ellipsis className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setEditing({ rule })}>{t("edit")}</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setDeleting(rule)}>
                      {t("delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit && rules.length < MAX_RULES && (
        <div className="rounded-lg border border-dashed border-border p-4">
          {rules.length === 0 && (
            <p className="mb-3 text-sm text-muted-foreground">{t("empty")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              {t("newRule")}
            </Button>
            {starters.map(({ key, draft }) => (
              <Button key={key} variant="outline" onClick={() => setEditing({ start: draft })}>
                {draft.name}
              </Button>
            ))}
          </div>
        </div>
      )}
      {!canEdit && <p className="text-sm text-muted-foreground">{t("adminsOnly")}</p>}

      <DailyLimit info={info} onSave={onSaveSettings} />

      {editing && (
        <RuleDialog
          info={info}
          rule={editing.rule}
          start={editing.start}
          onClose={() => setEditing(null)}
          onSaved={(rule) => {
            put(rule);
            setEditing(null);
          }}
          onContactAdded={onContactAdded}
        />
      )}
      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("deleteTitle", { name: deleting?.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("deleteDesc")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              {t("cancel")}
            </Button>
            <Button variant="destructive" onClick={() => deleting && void remove(deleting)}>
              {t("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function DailyLimit({
  info,
  onSave,
}: {
  info: ReadyInfo;
  onSave: (settings: AlertSettings) => Promise<boolean>;
}) {
  const t = useTranslations("AiRules");
  const [draft, setDraft] = useState(String(info.settings.daily_read_limit));
  const value = Number(draft);
  const valid = Number.isInteger(value) && value >= 1 && value <= 5000;

  return (
    <form
      className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void onSave({ ...info.settings, daily_read_limit: value });
      }}
    >
      <label htmlFor="daily-limit">{t("dailyLimit")}</label>
      <Input
        id="daily-limit"
        type="number"
        min={1}
        max={5000}
        className="w-24"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        disabled={!info.can_edit}
        aria-invalid={!valid}
      />
      <span>{t("readToday", { count: info.reads_today })}</span>
      {valid && value !== info.settings.daily_read_limit && (
        <Button type="submit" size="sm" variant="outline">
          {t("save")}
        </Button>
      )}
    </form>
  );
}
