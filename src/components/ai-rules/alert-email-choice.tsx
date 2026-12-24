"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import type { AlertContact } from "@/lib/ai-rules/types";

export function AlertEmailChoice({
  token,
  email,
  workspace,
  initial,
}: {
  token: string;
  email: string;
  workspace: string;
  initial: AlertContact["status"];
}) {
  const t = useTranslations("AlertEmail");
  const [status, setStatus] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function choose(agree: boolean) {
    setSaving(true);
    setFailed(false);
    try {
      const res = await fetch("/api/alert-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, agree }),
      });
      if (!res.ok) throw new Error();
      setStatus(agree ? "confirmed" : "stopped");
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div aria-live="polite">
      <h1 className="text-lg font-semibold text-foreground">{t(`${status}.title`, { workspace })}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t(`${status}.body`, { workspace, email })}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {status !== "confirmed" && (
          <Button onClick={() => void choose(true)} disabled={saving}>
            {t("agree")}
          </Button>
        )}
        {status !== "stopped" && (
          <Button variant="outline" onClick={() => void choose(false)} disabled={saving}>
            {t(status === "pending" ? "refuse" : "stop")}
          </Button>
        )}
      </div>
      {failed && <p className="mt-3 text-sm text-destructive">{t("failed")}</p>}
    </div>
  );
}
