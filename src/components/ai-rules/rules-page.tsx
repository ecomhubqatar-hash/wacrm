"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Info, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import type { AiRulesInfo } from "@/app/api/ai-rules/route";
import { AiGate } from "@/components/billing/ai-gate";
import { AiSupervisionOffer } from "@/components/billing/ai-supervision-offer";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AlertContact, AlertSettings } from "@/lib/ai-rules/types";
import { AiStatus } from "@/components/billing/ai-status";
import { useBilling } from "@/hooks/use-billing";
import { recallView, useRememberView } from "@/lib/view-cache";
import { AlertsForm } from "./alerts-form";
import { ContactsList } from "./contacts-list";
import { EventsList } from "./events-list";
import { request } from "./request";
import { RulesList } from "./rules-list";

export type ReadyInfo = Extract<AiRulesInfo, { state: "ready" }>;

const OWNER = "owner";

export function RulesPage() {
  const t = useTranslations("AiRules");
  return (
    <div className="max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <AiSupervisionOffer />
      </div>
      <AiGate>
        <RulesContent />
      </AiGate>
    </div>
  );
}

function RulesContent() {
  const t = useTranslations("AiRules");
  const [info, setInfo] = useState<AiRulesInfo | null>(
    () => recallView<AiRulesInfo>("ai-rules") ?? null,
  );
  const [failed, setFailed] = useState(false);
  useRememberView("ai-rules", info ?? undefined);

  const load = useCallback(async () => {
    try {
      setInfo(await request<AiRulesInfo>("", "GET"));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (failed && !info) {
    return (
      <div className="mt-6 space-y-3">
        <p className="text-sm text-muted-foreground">{t("loadFailed")}</p>
        <Button variant="outline" onClick={() => void load()}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (!info) return <Loader2 className="mx-auto my-12 size-6 animate-spin text-muted-foreground" />;
  if (info.state !== "ready") {
    return <Note className="mt-6">{t(info.state === "locked" ? "locked" : "needsUpdate")}</Note>;
  }
  return <RulesTabs info={info} onChange={setInfo} reload={load} />;
}

function RulesTabs({
  info,
  onChange,
  reload,
}: {
  info: ReadyInfo;
  onChange: (info: ReadyInfo) => void;
  reload: () => Promise<void>;
}) {
  const t = useTranslations("AiRules");
  const { info: billing } = useBilling();
  const waiting = info.events.filter((e) => e.status === "suggested").length;

  async function saveSettings(settings: AlertSettings): Promise<boolean> {
    try {
      const saved = await request<{ settings: AlertSettings }>("/settings", "PUT", settings);
      onChange({ ...info, settings: saved.settings });
      toast.success(t("saved"));
      return true;
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("saveFailed"));
      return false;
    }
  }

  const setContacts = (contacts: AlertContact[]) => onChange({ ...info, contacts });
  const addContact = (contact: AlertContact) => setContacts([...info.contacts, contact]);

  const managers = [
    { value: OWNER, label: t("managerOwner") },
    ...info.members.map((m) => ({ value: m.id, label: m.name })),
  ];

  return (
    <>
      <AiStatus
        current="supervision"
        refreshKey={`${info.rules.map((r) => r.status).join()} ${info.settings.no_reply_on}`}
      />
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-4 py-3">
        <div className="min-w-0 flex-1 basis-64">
          <Label htmlFor="rules-manager" className="font-medium text-foreground">
            {t("manager")}
          </Label>
          <p className="mt-0.5 text-sm text-muted-foreground">{t("managerHint")}</p>
        </div>
        <Select
          items={managers}
          value={info.settings.manager_id ?? OWNER}
          onValueChange={(value) =>
            void saveSettings({
              ...info.settings,
              manager_id: value === OWNER ? null : (value as string),
            })
          }
          disabled={!info.can_edit}
        >
          <SelectTrigger id="rules-manager" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {managers.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Tabs defaultValue="rules" className="mt-6">
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="rules">{t("tabRules")}</TabsTrigger>
          <TabsTrigger value="alerts">{t("tabAlerts")}</TabsTrigger>
          <TabsTrigger value="contacts">{t("tabContacts")}</TabsTrigger>
          <TabsTrigger value="events">
            {waiting > 0 ? t("tabEventsCount", { count: waiting }) : t("tabEvents")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="mt-4 space-y-4">
          {!info.ai_ready && (
            <Note>
              {info.ai_shared
                ? t("noteAiShared")
                : t.rich("noteAi", {
                    link: (chunks) => (
                      <Link href="/clients" className="font-medium text-foreground underline underline-offset-2">
                        {chunks}
                      </Link>
                    ),
                  })}
            </Note>
          )}
          {info.ai_ready && billing?.ai_addon === "trial" && billing.pack_credits && (
            <Note>{t("trialLeft", { count: billing.pack_credits.extra })}</Note>
          )}
          <RulesList
            info={info}
            onChange={onChange}
            onSaveSettings={saveSettings}
            onContactAdded={addContact}
          />
        </TabsContent>

        <TabsContent value="alerts" className="mt-4 space-y-4">
          {!info.email_ready && <Note>{t("noteEmail")}</Note>}
          {info.settings.no_reply_on && !info.timer_ok && <Note>{t("noteTimer")}</Note>}
          <AlertsForm
            // Start over from what was saved, also when the manager changed.
            key={JSON.stringify(info.settings)}
            info={info}
            onSave={saveSettings}
            onContactAdded={addContact}
          />
        </TabsContent>

        <TabsContent value="contacts" className="mt-4">
          <ContactsList info={info} onChange={setContacts} />
        </TabsContent>

        <TabsContent value="events" className="mt-4">
          <EventsList info={info} reload={reload} />
        </TabsContent>
      </Tabs>
    </>
  );
}

function Note({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={`flex items-start gap-2.5 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground ${className}`}
    >
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
