"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Sparkles, X } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { DraftedRule } from "@/lib/ai-rules/ask";
import {
  MAX_ACTIONS,
  MAX_NAME,
  MAX_WHEN,
  type AiRule,
  type AlertContact,
  type RuleAction,
  type RuleDraft,
} from "@/lib/ai-rules/types";
import { createClient } from "@/lib/supabase/client";
import { request } from "./request";
import { PersonSelect } from "./person-select";
import type { ReadyInfo } from "./rules-page";

interface Props {
  info: ReadyInfo;
  /** Set when changing an existing rule. */
  rule?: AiRule;
  /** A ready-made rule to begin with. */
  start?: RuleDraft;
  onClose: () => void;
  onSaved: (rule: AiRule) => void;
  onContactAdded: (contact: AlertContact) => void;
}

export function RuleDialog({ info, rule, start, onClose, onSaved, onContactAdded }: Props) {
  const t = useTranslations("AiRules.dialog");
  const initial: RuleDraft = rule ?? start ?? { name: "", when_text: "", actions: [] };
  const [draft, setDraft] = useState<RuleDraft>({
    name: initial.name,
    when_text: initial.when_text,
    actions: initial.actions,
  });
  const [words, setWords] = useState("");
  const [notPossible, setNotPossible] = useState<string[]>([]);
  const [busy, setBusy] = useState<"write" | "save" | null>(null);

  async function run(kind: "write" | "save", work: () => Promise<void>) {
    setBusy(kind);
    try {
      await work();
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("failed"));
    } finally {
      setBusy(null);
    }
  }

  const write = () =>
    run("write", async () => {
      const { draft: written } = await request<{ draft: DraftedRule }>("/draft", "POST", {
        text: words,
      });
      const { not_possible, ...next } = written;
      setDraft(next);
      setNotPossible(not_possible);
    });

  const save = () =>
    run("save", async () => {
      const saved = await request<{ rule: AiRule }>(
        rule ? `/${rule.id}` : "",
        rule ? "PATCH" : "POST",
        draft,
      );
      onSaved(saved.rule);
    });

  const complete = draft.name.trim() && draft.when_text.trim() && draft.actions.length > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t(rule ? "editTitle" : "newTitle")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {!rule && !start && info.ai_ready && (
          <div className="space-y-2 rounded-lg bg-muted p-3">
            <Label htmlFor="rule-words">{t("words")}</Label>
            <Textarea
              id="rule-words"
              rows={3}
              maxLength={1000}
              className="bg-card"
              placeholder={t("wordsPlaceholder")}
              value={words}
              onChange={(e) => setWords(e.target.value)}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={write}
              disabled={!words.trim() || busy !== null}
            >
              {busy === "write" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              {t("write")}
            </Button>
            {notPossible.length > 0 && (
              <div className="text-sm text-foreground" role="status">
                <p>{t("notPossible")}</p>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {notPossible.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="rule-name">{t("name")}</Label>
          <Input
            id="rule-name"
            maxLength={MAX_NAME}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="rule-when">{t("when")}</Label>
          <Textarea
            id="rule-when"
            rows={3}
            maxLength={MAX_WHEN}
            placeholder={t("whenPlaceholder")}
            value={draft.when_text}
            onChange={(e) => setDraft({ ...draft, when_text: e.target.value })}
          />
        </div>
        <ActionsEditor
          info={info}
          actions={draft.actions}
          onChange={(actions) => setDraft({ ...draft, actions })}
          onContactAdded={onContactAdded}
        />
        {info.ai_ready && <TryOnChat name={draft.name} whenText={draft.when_text} />}
        {!rule && <p className="text-sm text-muted-foreground">{t("startsAsSuggest")}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={save} disabled={!complete || busy !== null}>
            {busy === "save" && <Loader2 className="size-4 animate-spin" />}
            {t(rule ? "save" : "add")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ActionsEditor({
  info,
  actions,
  onChange,
  onContactAdded,
}: {
  info: ReadyInfo;
  actions: RuleAction[];
  onChange: (actions: RuleAction[]) => void;
  onContactAdded: (contact: AlertContact) => void;
}) {
  const t = useTranslations("AiRules.dialog");
  const tags = info.tags.map((tag) => ({ value: tag.id, label: tag.name }));

  const kinds = (["assign", "notify", "tag", "pause_ai"] as const).map((value) => ({
    value,
    label: t(`kind.${value}`),
    // One chat has one owner, and pausing twice does nothing.
    blocked:
      (value === "tag" && tags.length === 0) ||
      ((value === "assign" || value === "pause_ai") && actions.some((a) => a.type === value)),
  }));

  const fresh = (type: RuleAction["type"]): RuleAction => {
    if (type === "tag") return { type, tag_id: tags[0].value };
    if (type === "pause_ai") return { type };
    return { type, to: "manager" };
  };
  const replace = (index: number, action: RuleAction) =>
    onChange(actions.map((a, i) => (i === index ? action : a)));
  const next = kinds.find((k) => !k.blocked && !actions.some((a) => a.type === k.value));

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{t("do")}</legend>
      {actions.map((action, index) => (
        // The list has no ids and rows hold no state of their own.
        <div key={index} className="flex flex-wrap items-center gap-2">
          <Select
            items={kinds}
            value={action.type}
            onValueChange={(type) => replace(index, fresh(type as RuleAction["type"]))}
          >
            <SelectTrigger className="w-48" aria-label={t("actionLabel", { number: index + 1 })}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {kinds.map((k) => (
                <SelectItem
                  key={k.value}
                  value={k.value}
                  disabled={k.blocked && k.value !== action.type}
                >
                  {k.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {action.type === "tag" && (
            <Select
              items={tags}
              value={action.tag_id}
              onValueChange={(tag_id) => replace(index, { type: "tag", tag_id: tag_id as string })}
            >
              <SelectTrigger className="w-56" aria-label={t("tagLabel", { number: index + 1 })}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tags.map((tag) => (
                  <SelectItem key={tag.value} value={tag.value}>
                    {tag.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {(action.type === "assign" || action.type === "notify") && (
            <PersonSelect
              info={info}
              value={action.to}
              onChange={(to) => replace(index, { type: action.type, to })}
              label={t("personLabel", { number: index + 1 })}
              // A chat can only be given to someone in the team.
              onContactAdded={action.type === "notify" ? onContactAdded : undefined}
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("removeAction", { number: index + 1 })}
            onClick={() => onChange(actions.filter((_, i) => i !== index))}
          >
            <X className="size-4" />
          </Button>
        </div>
      ))}
      {actions.length < MAX_ACTIONS && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange([...actions, fresh(next?.value ?? "notify")])}
        >
          <Plus className="size-4" />
          {t("addAction")}
        </Button>
      )}
    </fieldset>
  );
}

interface TryResult {
  matched: boolean;
  reason: string | null;
  summary: string;
}

function TryOnChat({ name, whenText }: { name: string; whenText: string }) {
  const t = useTranslations("AiRules.dialog");
  const [chats, setChats] = useState<{ value: string; label: string }[] | null>(null);
  const [chat, setChat] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const [result, setResult] = useState<TryResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("conversations")
      .select("id, last_message_text, contact:contacts(name, phone)")
      .not("last_inbound_at", "is", null)
      .order("last_message_at", { ascending: false })
      .limit(30)
      .then(({ data }) => {
        if (cancelled) return;
        const rows = (data ?? []) as unknown as {
          id: string;
          last_message_text: string | null;
          contact: { name: string | null; phone: string | null } | null;
        }[];
        setChats(
          rows.map((row) => {
            const who = row.contact?.name?.trim() || row.contact?.phone || t("someone");
            const last = row.last_message_text?.slice(0, 40);
            return { value: row.id, label: last ? `${who}: ${last}` : who };
          }),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  if (!chats?.length) return null;

  async function tryIt() {
    setTrying(true);
    setResult(null);
    try {
      setResult(
        await request<TryResult>("/try", "POST", {
          name,
          when_text: whenText,
          conversation_id: chat,
        }),
      );
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("failed"));
    } finally {
      setTrying(false);
    }
  }

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <Label htmlFor="try-chat">{t("try")}</Label>
      <div className="flex flex-wrap gap-2">
        <Select
          items={chats}
          value={chat}
          onValueChange={(value) => {
            setChat(value as string);
            setResult(null);
          }}
        >
          <SelectTrigger id="try-chat" className="min-w-0 flex-1 basis-56">
            <SelectValue placeholder={t("tryPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {chats.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={tryIt} disabled={!chat || !whenText.trim() || trying}>
          {trying && <Loader2 className="size-4 animate-spin" />}
          {t("tryButton")}
        </Button>
      </div>
      <div role="status">
        {result && (
          <div className="rounded-lg bg-muted px-3 py-2 text-sm">
            <p className="font-medium text-foreground">{t(result.matched ? "tryYes" : "tryNo")}</p>
            <p className="mt-0.5 text-muted-foreground">{result.reason || result.summary}</p>
          </div>
        )}
      </div>
    </div>
  );
}
