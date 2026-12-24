"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { FileText, Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";

import type { BillingInfo } from "@/app/api/billing/route";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/hooks/use-auth";
import { useBilling } from "@/hooks/use-billing";
import { TERMS_VERSION } from "@/lib/platform/terms";

const RULES = ["ruleOptIn", "ruleBanned", "ruleMeta"] as const;

/** Shown instead of the CRM until the terms are accepted. */
export function TermsScreen({ info }: { info: BillingInfo }) {
  const t = useTranslations("ClientTerms");
  const { signOut } = useAuth();
  const { refresh } = useBilling();
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);

  async function accept() {
    setSaving(true);
    try {
      const res = await fetch("/api/billing/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: TERMS_VERSION }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      await refresh();
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("failed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto max-w-lg py-8 sm:py-16">
      <div className="rounded-lg border border-border bg-card p-6">
        <FileText className="size-6 text-muted-foreground" aria-hidden />
        <h1 className="mt-4 text-lg font-semibold text-foreground">
          {t(info.terms_version ? "updatedTitle" : "title")}
        </h1>
        {info.can_manage ? (
          <>
            <p className="mt-1 text-sm text-muted-foreground">{t("intro")}</p>
            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-foreground">
              {RULES.map((rule) => (
                <li key={rule}>{t(rule)}</li>
              ))}
            </ul>
            <label className="mt-5 flex cursor-pointer items-start gap-3 border-t border-border pt-5 text-sm text-foreground">
              <Checkbox checked={agreed} onCheckedChange={setAgreed} className="mt-0.5" />
              <span>
                {t.rich("agree", {
                  link: (chunks) => (
                    <Link
                      href="/terms"
                      target="_blank"
                      className="font-medium text-primary underline underline-offset-2"
                    >
                      {chunks}
                    </Link>
                  ),
                })}
              </span>
            </label>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">{t("askAdmin")}</p>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          {info.can_manage && (
            <Button onClick={() => void accept()} disabled={!agreed || saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {t("continue")}
            </Button>
          )}
          <Button variant="ghost" onClick={() => void signOut()}>
            <LogOut className="size-4" aria-hidden />
            {t("signOut")}
          </Button>
        </div>
      </div>
    </section>
  );
}
