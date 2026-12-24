"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Loader2, LockKeyhole } from "lucide-react";
import { useTranslations } from "next-intl";

import { buttonVariants } from "@/components/ui/button";
import { useBilling } from "@/hooks/use-billing";

/**
 * Shows how to unlock the AI features instead of the page while the
 * workspace doesn't have them. This is only what people see: the database
 * and the API routes do the actual locking.
 */
export function AiGate({ children }: { children: ReactNode }) {
  const t = useTranslations("Billing");
  const { info, loading } = useBilling();
  if (loading) {
    return <Loader2 className="mx-auto my-12 size-6 animate-spin text-muted-foreground" />;
  }
  // No info: billing isn't set up here, so nothing is locked.
  if (!info || info.has_ai) return children;

  return (
    <div className="mt-6 max-w-lg rounded-lg border border-border bg-card p-6">
      <LockKeyhole className="size-6 text-muted-foreground" aria-hidden />
      <h2 className="mt-4 text-lg font-semibold text-foreground">{t("aiLockedTitle")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("aiDesc")}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/settings?tab=billing" className={buttonVariants()}>
          {t("aiSee")}
        </Link>
        <Link href="/agents/guide" className={buttonVariants({ variant: "outline" })}>
          {t("aiGuideLink")}
        </Link>
      </div>
    </div>
  );
}
