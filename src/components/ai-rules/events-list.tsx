"use client";

import { useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { getDateLocale } from "@/i18n/date-locale";
import type { RuleEventStatus } from "@/lib/ai-rules/types";
import { canSendMessages } from "@/lib/auth/roles";
import { useActionText } from "./action-text";
import { request } from "./request";
import type { ReadyInfo } from "./rules-page";

/** What the AI noticed, newest first. Suggestions can be accepted here. */
export function EventsList({
  info,
  reload,
}: {
  info: ReadyInfo;
  reload: () => Promise<void>;
}) {
  const t = useTranslations("AiRules.events");
  const dateLocale = getDateLocale(useLocale());
  const actionText = useActionText(info);
  const { accountRole } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(id: string, decision: "apply" | "dismiss") {
    setBusy(id);
    try {
      const { status } = await request<{ status: RuleEventStatus }>(`/events/${id}`, "POST", {
        decision,
      });
      if (status === "failed") toast.error(t("partly"));
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("failedToSave"));
    }
    await reload();
    setBusy(null);
  }

  if (info.events.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
        {t("empty")}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {info.events.map((event) => (
        <li key={event.id} className="p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className="font-medium text-foreground">
              {event.rule_name}
              <span className="font-normal text-muted-foreground"> · </span>
              <Link
                href={`/inbox?c=${event.conversation_id}`}
                className="underline-offset-2 hover:underline"
              >
                {event.contact_name ?? t("someone")}
              </Link>
            </h2>
            <span className="text-xs text-muted-foreground">
              {formatDistanceToNow(new Date(event.created_at), {
                addSuffix: true,
                locale: dateLocale,
              })}
            </span>
          </div>
          <p className="mt-1 text-sm text-foreground">{event.reason}</p>
          {event.summary && <p className="mt-1 text-sm text-muted-foreground">{event.summary}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 basis-56 text-muted-foreground">
              {t(`status.${event.status}`)}: {event.actions.map(actionText).join(", ")}
            </span>
            {event.status === "suggested" && accountRole && canSendMessages(accountRole) && (
              <>
                <Button size="sm" disabled={busy !== null} onClick={() => decide(event.id, "apply")}>
                  {t("doIt")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => decide(event.id, "dismiss")}
                >
                  {t("dismiss")}
                </Button>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
